import contextlib
import copy
import hashlib
import importlib.util
import io
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest

if os.name == "nt":
    _RealTemporaryDirectory = tempfile.TemporaryDirectory

    class _WindowsTolerantTemporaryDirectory(_RealTemporaryDirectory):
        def __init__(self, *args, **kwargs):
            kwargs.setdefault("ignore_cleanup_errors", True)
            super().__init__(*args, **kwargs)

    tempfile.TemporaryDirectory = _WindowsTolerantTemporaryDirectory
from pathlib import Path
from types import SimpleNamespace
from unittest import mock


SCRIPT_PATH = Path(__file__).resolve().parent.parent / "rollback-release.py"
SPEC = importlib.util.spec_from_file_location("rollback_release", SCRIPT_PATH)
rollback = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(rollback)

PROJECT = "k10fyzmeoemrg9agnrr90zfk"
COMMITS = ["1" * 40, "2" * 40, "3" * 40]
EXTRA_COMMIT = "4" * 40
EXTRA_COMMIT_2 = "5" * 40
NEW_COMMIT = "9" * 40
ALL_COMMITS = ["1" * 40, "2" * 40, "3" * 40, EXTRA_COMMIT, EXTRA_COMMIT_2, NEW_COMMIT]
DEPLOYMENTS = [
    {
        "deployment_id": 1574,
        "deployment_uuid": "nhmehqpxio4k2mter4zsuint",
        "commit": COMMITS[0],
        "finished_at_raw": "2026-12-17 19:24:54",
    },
    {
        "deployment_id": 1572,
        "deployment_uuid": "bs6pbtwslqqvssscqz3cbkpm",
        "commit": COMMITS[1],
        "finished_at_raw": "2026-12-17 19:21:06",
    },
    {
        "deployment_id": 1570,
        "deployment_uuid": "iezpqma6cjbrx78slhv2fwxl",
        "commit": COMMITS[2],
        "finished_at_raw": "2026-12-17 19:17:11",
    },
]
HISTORICAL_DEPLOYMENT = {
    "deployment_id": 1568,
    "deployment_uuid": "hist1568uuid00000000000001",
    "commit": EXTRA_COMMIT,
    "finished_at_raw": "2026-12-17 18:00:00",
}
NEW_DEPLOYMENT = {
    "deployment_id": 1576,
    "deployment_uuid": "new1576uuid000000000000001",
    "commit": NEW_COMMIT,
    "finished_at_raw": "2026-12-18 01:00:00",
}
INDEX_HASH = "9" * 64
EXPECTED_MIGRATION = "212_restore_general_expense_account"
CREATED_BY_FIRST_CHAR = {
    "1": "2026-12-17T19:24:00Z",
    "2": "2026-12-17T19:21:00Z",
    "3": "2026-12-17T19:17:00Z",
    "4": "2026-12-17T18:00:00Z",
    "5": "2026-12-17T17:00:00Z",
    "6": "2026-12-17T16:00:00Z",
    "9": "2026-12-18T00:55:00Z",
}


def created_for_commit(commit: str) -> str:
    return CREATED_BY_FIRST_CHAR.get(commit[0], "2026-12-17T15:00:00Z")


def image_hex(commit: str, service: str) -> str:
    frontend_map = {"1": "a", "2": "c", "3": "e", "4": "1", "5": "3", "6": "5", "9": "7"}
    backend_map = {"1": "b", "2": "d", "3": "f", "4": "2", "5": "4", "6": "6", "9": "8"}
    mapping = {"frontend": frontend_map, "backend": backend_map}
    return mapping[service][commit[0]] * 64


def image_id(commit: str, service: str) -> str:
    return "sha256:" + image_hex(commit, service)


def digest(commit: str, service: str) -> str:
    return f"{PROJECT}_{service}@{image_id(commit, service)}"


def valid_config(keep: int = 5) -> dict:
    return {
        "app_id": 3,
        "server_id": 1,
        "docker_images_to_keep_raw": str(keep),
        "docker_images_to_keep": keep,
        "required_coolify_non_current_tags": rollback.REQUIRED_COOLIFY_NON_CURRENT_TAGS,
        "force_docker_cleanup": True,
        "docker_cleanup_frequency": "0 0 * * *",
        "disable_application_image_retention": False,
        "config_errors": [],
        "config_valid": True,
    }


def make_entry(role: str, dep: dict, project: str = PROJECT) -> dict:
    commit = dep["commit"]
    tag, iso = rollback.make_predeploy_tag(dep["finished_at_raw"], commit)
    created = created_for_commit(commit)
    return {
        "project": project,
        "role": role,
        "deployment_id": dep["deployment_id"],
        "deployment_uuid": dep["deployment_uuid"],
        "commit": commit,
        "finished_at": iso,
        "finished_at_raw": dep["finished_at_raw"],
        "services": {
            "frontend": {
                "source_ref": f"{project}_frontend:{commit}",
                "retained_ref": f"{project}_frontend:{tag}",
                "tag": tag,
                "image_id": image_id(commit, "frontend"),
                "repo_digests": [digest(commit, "frontend")],
                "created": created,
                "index_html_sha256": INDEX_HASH,
                "index_assets": ["index.js"],
                "required_files_verified": True,
            },
            "backend": {
                "source_ref": f"{project}_backend:{commit}",
                "retained_ref": f"{project}_backend:{tag}",
                "tag": tag,
                "image_id": image_id(commit, "backend"),
                "repo_digests": [digest(commit, "backend")],
                "created": created,
                "baked_commit": commit,
                "expected_migration": EXPECTED_MIGRATION,
                "build_time": "2026-12-17T19:22:00Z",
                "version": "1.0.0",
                "required_files_verified": True,
            },
        },
    }


def manifest_entries(role_deps: list[tuple[str, dict]] | None = None) -> list[dict]:
    if role_deps is None:
        role_deps = list(zip(rollback.ROLE_ORDER, DEPLOYMENTS))
    return [make_entry(role, dep) for role, dep in role_deps]


def manifest_v1(entries: list | None = None) -> dict:
    return {
        "schema_version": 1,
        "generated_at": "2026-12-17T19:25:09Z",
        "project": PROJECT,
        "coolify_application_id": 3,
        "deployments": entries if entries is not None else manifest_entries(),
    }


def manifest_v2(entries: list) -> dict:
    return {
        "schema_version": 2,
        "generated_at": "2026-12-17T19:25:09Z",
        "project": PROJECT,
        "coolify_application_id": 3,
        "policy": rollback.policy_descriptor(),
        "retention": {
            "previous_deployments_retained": 2,
            "total_retained_deployments": 3,
            "window": "current deployment + 2 previous successful deployments",
            "required_coolify_non_current_tags": 5,
            "configured_docker_images_to_keep": 5,
            "historical_tag_policy": "test",
            "basis": ["test basis"],
            "host_prune_guard": {
                "path": "/tmp/test-cron",
                "present": True,
                "safe": True,
                "sha256": None,
                "reason": "file absent",
            },
            "restore_note": "test restore note",
        },
        "deployments": entries,
    }


def make_inspect_image(*, missing_refs: set[str] | None = None):
    missing_refs = missing_refs or set()

    def fake_inspect(ref: str):
        if ref in missing_refs:
            return None
        service = "frontend" if f"{PROJECT}_frontend:" in ref else None
        if service is None and f"{PROJECT}_backend:" in ref:
            service = "backend"
        if service is None:
            return None
        for commit in ALL_COMMITS:
            if ref.endswith(commit) or ref.endswith(commit[:12]):
                return {
                    "id": image_id(commit, service),
                    "repo_digests": [digest(commit, service)],
                    "created": created_for_commit(commit),
                }
        return None

    return fake_inspect


def repository_tags(entries: list, extra_tags: dict[str, list[str]] | None = None) -> dict:
    result: dict[str, list[dict]] = {}
    for entry in entries:
        for svc in rollback.ROLLBACK_SERVICES:
            item = entry["services"][svc]
            repo = f"{PROJECT}_{svc}"
            result.setdefault(repo, [])
            for ref in (item["source_ref"], item["retained_ref"]):
                repo_part, tag = ref.rsplit(":", 1)
                if not any(row["tag"] == tag for row in result[repo]):
                    result[repo].append(
                        {
                            "repository": repo_part,
                            "tag": tag,
                            "image_id": item["image_id"],
                            "ref": ref,
                        }
                    )
    for svc, tags in (extra_tags or {}).items():
        repo = f"{PROJECT}_{svc}"
        result.setdefault(repo, [])
        for tag in tags:
            result[repo].append(
                {"repository": repo, "tag": tag, "image_id": "sha256:" + "0" * 64, "ref": f"{repo}:{tag}"}
            )
    return result


def running_containers_for(entries: list[dict]) -> list[dict]:
    entry = next((e for e in entries if e.get("role") == "current"), entries[0])
    containers = []
    for svc in rollback.ROLLBACK_SERVICES:
        item = entry["services"][svc]
        containers.append(
            {
                "container_id": f"container-{svc}",
                "image_id": item["image_id"],
                "config_image": item["source_ref"],
                "running": True,
                "service": svc,
            }
        )
    return containers


@contextlib.contextmanager
def sync_environment(
    *,
    config: dict | None = None,
    deployments: list | None = None,
    history: list | None = None,
    inspect_image=None,
    create_tag_side_effect=None,
    create_tag_noop: bool = False,
    list_tags_override=None,
    container_refs=None,
    running_containers=None,
    extra_repository_entries: list | None = None,
):
    config = config if config is not None else valid_config()
    deployments = deployments if deployments is not None else DEPLOYMENTS
    history = history if history is not None else deployments
    created_tags: list[tuple[str, str, str]] = []
    inspect_image = inspect_image or make_inspect_image()

    def _build_tag_rows():
        rows: dict[str, list[dict]] = {}
        active = history[: rollback.ROLLBACK_TOTAL_DEPLOYMENTS]
        for role, dep in zip(rollback.ROLE_ORDER, active):
            entry = make_entry(role, dep)
            for svc in rollback.ROLLBACK_SERVICES:
                item = entry["services"][svc]
                repo, tag = item["source_ref"].rsplit(":", 1)
                rows.setdefault(repo, []).append(
                    {
                        "repository": repo,
                        "tag": tag,
                        "image_id": item["image_id"],
                        "ref": item["source_ref"],
                    }
                )
        for entry in extra_repository_entries or []:
            for svc in rollback.ROLLBACK_SERVICES:
                item = entry["services"][svc]
                for ref in (item["source_ref"], item["retained_ref"]):
                    repo, tag = ref.rsplit(":", 1)
                    rows.setdefault(repo, [])
                    if not any(row["tag"] == tag for row in rows[repo]):
                        rows[repo].append(
                            {"repository": repo, "tag": tag, "image_id": item["image_id"], "ref": ref}
                        )
        for _, retained_ref, expected_id in created_tags:
            repo, tag = retained_ref.rsplit(":", 1)
            rows.setdefault(repo, [])
            if not any(row["tag"] == tag for row in rows[repo]):
                rows[repo].append(
                    {"repository": repo, "tag": tag, "image_id": expected_id, "ref": retained_ref}
                )
        return rows

    def _current_tag_rows():
        if list_tags_override is not None:
            return list_tags_override()
        return _build_tag_rows()

    def fake_create_tag(source_ref: str, retained_ref: str, expected_id: str):
        rows = _current_tag_rows()
        repo, tag = retained_ref.rsplit(":", 1)
        if any(
            row.get("tag") == tag and row.get("image_id") == expected_id
            for row in rows.get(repo, [])
            if isinstance(row, dict)
        ):
            return
        created_tags.append((source_ref, retained_ref, expected_id))
        if create_tag_side_effect is not None:
            if isinstance(create_tag_side_effect, Exception):
                raise create_tag_side_effect
            result = create_tag_side_effect(source_ref, retained_ref, expected_id)
            if isinstance(result, Exception):
                raise result
        if create_tag_noop:
            return

    def fake_list_tags():
        return _current_tag_rows()

    refs = container_refs
    if running_containers is None:
        if refs is not None:
            running_containers = None
        else:
            running_containers = running_containers_for(
                [make_entry("current", depl) for depl in deployments[:1]]
            )

    with contextlib.ExitStack() as stack:
        stack.enter_context(
            mock.patch.object(
                rollback,
                "assert_host_prune_safe",
                return_value={"path": "/tmp/test-cron", "present": True, "safe": True, "unsafe_lines": []},
            )
        )
        stack.enter_context(mock.patch.object(rollback, "load_coolify_config", return_value=config))
        stack.enter_context(
            mock.patch.object(rollback, "load_coolify_deployments", return_value=history[:3])
        )
        stack.enter_context(
            mock.patch.object(
                rollback, "load_coolify_deployment_history", return_value=history
            )
        )
        stack.enter_context(mock.patch.object(rollback, "inspect_image", side_effect=inspect_image))
        stack.enter_context(
            mock.patch.object(
                rollback,
                "verify_frontend_image",
                return_value={
                    "index_html_sha256": INDEX_HASH,
                    "index_assets": ["index.js"],
                    "required_files_verified": True,
                },
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "verify_backend_image",
                side_effect=lambda ref, commit: {
                    "baked_commit": commit,
                    "expected_migration": EXPECTED_MIGRATION,
                    "build_time": "2026-12-17T19:22:00Z",
                    "version": "1.0.0",
                    "required_files_verified": True,
                },
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "create_or_verify_retained_tag", side_effect=fake_create_tag)
        )
        stack.enter_context(mock.patch.object(rollback, "list_repository_tags", side_effect=fake_list_tags))
        if refs is not None:
            stack.enter_context(mock.patch.object(rollback, "list_bound_container_image_refs", return_value=refs))
        if running_containers is not None:
            stack.enter_context(
                mock.patch.object(
                    rollback, "list_running_project_containers", return_value=running_containers
                )
            )
        yield {"created_tags": created_tags}


@contextlib.contextmanager
def manifest_live_environment(
    entries: list | None = None,
    *,
    history: list | None = None,
    inspect_image=None,
    repository_tags_override: dict | None = None,
    running_containers: list | None = None,
    config: dict | None = None,
    config_side_effect: Exception | None = None,
):
    entries = entries if entries is not None else manifest_entries()
    history = history if history is not None else DEPLOYMENTS
    inspect_image = inspect_image or make_inspect_image()
    tags = (
        repository_tags_override
        if repository_tags_override is not None
        else repository_tags(entries)
    )
    if running_containers is None:
        running_containers = running_containers_for(
            [make_entry("current", history[0])] if history else entries
        )
    with contextlib.ExitStack() as stack:
        stack.enter_context(
            mock.patch.object(
                rollback,
                "load_coolify_config",
                **(
                    {"side_effect": config_side_effect}
                    if config_side_effect is not None
                    else {"return_value": config or valid_config()}
                ),
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback, "load_coolify_deployment_history", return_value=history
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "list_repository_tags", return_value=tags)
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "list_running_project_containers",
                return_value=running_containers,
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "inspect_image", side_effect=inspect_image)
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "verify_frontend_image",
                side_effect=AssertionError("status check must not execute frontend image"),
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "verify_backend_image",
                side_effect=AssertionError("status check must not execute backend image"),
            )
        )
        yield {
            "tags": tags,
            "running_containers": running_containers,
        }


# ---------------------------------------------------------------------------
# Gate 3C Stage 2 synthetic quiescence fixtures
# ---------------------------------------------------------------------------

QUIESCENCE_HOST_IDENTITY = {
    "hostname": "test-host",
    "boot_id": "boot-test-01",
}

QUIESCENCE_OWNER = {
    "role": "rollback_helper",
    "identity": "rollback-helper:test-instance",
    "instance_id": "test-instance",
    "pid": 4321,
    "uid": 0,
    "process_start": "start:1",
    "boot_id": QUIESCENCE_HOST_IDENTITY["boot_id"],
}


def make_test_quiescence_context(
    *,
    entry=None,
    manifest_sha: str | None = None,
    expected_gates=None,
):
    entry = entry if entry is not None else manifest_entries()[1]
    protected_images = {
        svc: {
            "ref": entry["services"][svc]["retained_ref"],
            "image_id": entry["services"][svc]["image_id"],
        }
        for svc in rollback.ROLLBACK_SERVICES
    }
    return rollback.make_quiescence_context(
        project=PROJECT,
        role=entry["role"],
        deployment_id=entry["deployment_id"],
        commit=entry["commit"],
        manifest_sha256=manifest_sha or ("a" * 64),
        protected_images=protected_images,
        expected_host_gates=expected_gates,
        target_aware_contract_version=rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION,
    )


def synthetic_target_descriptor(context, host_identity, acquisition_id):
    """Build a self-consistent sealed target descriptor for Fake adapter tests."""
    project = context["project"]
    role = context["role"]
    deployment_id = context["deployment_id"]
    commit = context["commit"]
    protected_images = copy.deepcopy(context["protected_images"])
    source_images = {}
    for svc in rollback.ROLLBACK_SERVICES:
        source_images[svc] = {
            "source_ref": f"{project}_{svc}:{commit}",
            "image_id": protected_images[svc]["image_id"],
        }
    baseline = {}
    transition = {}
    for svc in rollback.ROLLBACK_SERVICES:
        baseline[svc] = {
            "container_id": hashlib.sha256(f"baseline-{project}-{svc}".encode()).hexdigest()[:64],
            "name": f"{project}-{svc}-baseline",
            "config_image": source_images[svc]["source_ref"],
            "image_id": protected_images[svc]["image_id"],
        }
        transition[svc] = {
            "role": role,
            "deployment_id": deployment_id,
            "commit": commit,
            "from_container_id": baseline[svc]["container_id"],
            "from_config_image": baseline[svc]["config_image"],
            "from_image_id": baseline[svc]["image_id"],
            "to_config_image": protected_images[svc]["ref"],
            "to_image_id": protected_images[svc]["image_id"],
        }

    def synthetic_inventory(labels):
        return {
            "container_id": hashlib.sha256(f"inventory-{project}-{labels}".encode()).hexdigest()[:64],
            "name": f"cz-{labels}-1",
            "config_image": f"docker.io/example/{labels}:1",
            "image_id": "sha256:" + hashlib.sha256(f"image-{labels}".encode()).hexdigest(),
        }

    invariants = {
        "mysql": synthetic_inventory("mysql"),
        "redis": synthetic_inventory("redis"),
        "supporting_controls": {"coolify-proxy": synthetic_inventory("coolify-proxy")},
        "application_baseline": baseline,
        "coolify_control_plane": synthetic_inventory("coolify"),
    }
    payload = {
        "contract_version": rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION,
        "acquisition_id": acquisition_id,
        "project": project,
        "host_identity": copy.deepcopy(host_identity),
        "manifest_schema_version": 2,
        "manifest_sha256": context["manifest_sha256"],
        "selected_target": {
            "role": role,
            "deployment_id": deployment_id,
            "commit": commit,
            "source_images": source_images,
            "protected_images": protected_images,
            "expected_transition": transition,
        },
        "protected_fleet_invariants": invariants,
        "cleanup_gate_set": {
            "paths": list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
            "gate_set_sha256": rollback.QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256,
        },
    }
    return rollback.validate_sealed_target_descriptor(
        rollback.seal_quiescence_evidence(payload)
    )


def augment_quiescence_context(
    context,
    *,
    owner=None,
    host_identity=None,
    acquisition_id=None,
    action="test",
):
    augmented = copy.deepcopy(context)
    augmented["quiescence"] = {
        "owner": copy.deepcopy(owner if owner is not None else QUIESCENCE_OWNER),
        "host_identity": copy.deepcopy(
            host_identity if host_identity is not None else QUIESCENCE_HOST_IDENTITY
        ),
        "acquisition_id": acquisition_id or ("acq-" + "1" * 32),
        "action": action,
    }
    return augmented


def synthetic_canonical_library_source(value=42):
    return (
        f"SYNTHETIC_LIBRARY_VALUE = {value!r}\n"
        f"QUIESCENCE_PACKAGE_FORMAT = {rollback.QUIESCENCE_PACKAGE_FORMAT!r}\n"
        f"QUIESCENCE_PACKAGE_FORMAT_VERSION = {rollback.QUIESCENCE_PACKAGE_FORMAT_VERSION!r}\n"
        f"QUIESCENCE_PACKAGE_VERSION = {rollback.QUIESCENCE_PACKAGE_VERSION!r}\n"
        f"QUIESCENCE_ADAPTER_CONTRACT_VERSION = {rollback.QUIESCENCE_ADAPTER_CONTRACT_VERSION!r}\n"
        f"TARGET_DESCRIPTOR_CONTRACT_VERSION = {rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION!r}\n"
        f"QUIESCENCE_STATE_SCHEMA_VERSION = {rollback.QUIESCENCE_STATE_SCHEMA_VERSION!r}\n"
        f"QUIESCENCE_EVIDENCE_SCHEMA_VERSION = {rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION!r}\n"
        f"SCHEMA_VERSION = {rollback.SCHEMA_VERSION!r}\n"
        f"SUPPORTED_SCHEMA_VERSIONS = {set(rollback.SUPPORTED_SCHEMA_VERSIONS)!r}\n"
        f"MANIFEST_WRITABLE_SCHEMAS = {frozenset(rollback.MANIFEST_WRITABLE_SCHEMAS)!r}\n"
        f"MANIFEST_READ_ONLY_SCHEMAS = {frozenset(rollback.MANIFEST_READ_ONLY_SCHEMAS)!r}\n"
        f"QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES = {rollback.QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES!r}\n"
    ).encode("utf-8")


def attach_synthetic_descriptor(
    context,
    *,
    host_identity=None,
    acquisition_id="acq-" + "1" * 32,
):
    """Test-only attachment through internal normalization for evidence fixtures."""
    descriptor = synthetic_target_descriptor(
        context,
        copy.deepcopy(host_identity if host_identity is not None else QUIESCENCE_HOST_IDENTITY),
        acquisition_id,
    )
    return rollback._normalize_quiescence_context(
        {
            "project": context["project"],
            "role": context["role"],
            "deployment_id": context["deployment_id"],
            "commit": context["commit"],
            "manifest_sha256": context["manifest_sha256"],
            "protected_images": copy.deepcopy(context["protected_images"]),
            "expected_host_gates": copy.deepcopy(context["expected_host_gates"]),
            "target_descriptor": descriptor,
            "target_aware_contract_version": rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION,
        }
    )


def valid_quiescence_evidence(context, *, verified_at=None):
    target = rollback.quiescence_target_descriptor(context)
    q = context["quiescence"]
    now = verified_at or rollback._quiescence_format_utc(rollback._quiescence_now_utc())
    cid = "coolify-app-1"
    image_id = "sha256:" + "1" * 64
    base_row = {
        "id": cid,
        "name": "coolify",
        "image_ref": "docker.io/coollabsio/coolify:4.7.12",
        "image_id": image_id,
    }
    observed_row = {
        **base_row,
        "status": "exited",
        "running": False,
        "paused": False,
        "restarting": False,
        "restart_policy": "unless-stopped",
        "restart_suppressed": True,
        "restart_suppression_evidence": "restart-policy-guard-verified",
    }
    gates = [
        {
            "path": gate_path,
            "gate_type": "flock_wrapper",
            "active": True,
            "sha256": "b" * 64,
        }
        for gate_path in context["expected_host_gates"]
    ]
    payload = {
        "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
        "evidence_type": "court_quiescence_verification",
        "acquisition_id": q["acquisition_id"],
        "target": target,
        "host_identity": copy.deepcopy(q["host_identity"]),
        "owner": copy.deepcopy(q["owner"]),
        "verifier": {
            "identity": "independent-verifier:test",
            "independent": True,
            "method": "synthetic-independent-verifier",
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
            "expected": [base_row],
            "observed": [observed_row],
        },
        "restart_suppression": {
            "verified": True,
            "automatic_restart_blocked": True,
            "external_watchdog_absent": True,
            "evidence": "host-restart-guard-verified",
            "policies": {cid: "unless-stopped"},
        },
        "cleanup_processes": {
            "inventory_complete": True,
            "running": [],
            "unaccounted": [],
            "expected_absent": True,
            "inspected_sources": ["proc", "cgroup", "host-ps"],
        },
        "drain": {
            "previously_admitted_cleanup": [
                {"id": "cleanup-drain-1", "status": "completed", "drained": True}
            ],
            "drained": True,
            "pending": [],
            "timeout_occurred": False,
            "completed_at": now,
            "quiet_period_seconds": 30,
            "evidence": "synthetic-drain-complete",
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
            "inventory_hash": "c" * 64,
            "evidence": "docker-ops-complete",
        },
        "unaccounted_cleanup_actors": [],
    }
    return rollback.seal_quiescence_evidence(payload)


def valid_post_rollback_evidence(context, protected_images=None, container_states=None):
    target = rollback.quiescence_target_descriptor(context)
    q = context["quiescence"]
    expected_images = context["protected_images"]
    protected_payload = {}
    container_payload = {}
    for svc in rollback.ROLLBACK_SERVICES:
        expected = expected_images[svc]
        provided_protected = (
            protected_images.get(svc, {}) if isinstance(protected_images, dict) else {}
        )
        observed_id = provided_protected.get("observed_image_id", expected["image_id"])
        protected_payload[svc] = {
            "ref": expected["ref"],
            "image_id": expected["image_id"],
            "observed_image_id": observed_id,
        }
        provided_container = (
            container_states.get(svc, {}) if isinstance(container_states, dict) else {}
        )
        container_payload[svc] = {
            "running": provided_container.get("running", True),
            "status": provided_container.get("status", "running"),
            "healthy": provided_container.get("healthy", True),
            "image_id": provided_container.get("image_id", expected["image_id"]),
            "config_image": provided_container.get("config_image", expected["ref"]),
        }
    payload = {
        "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
        "evidence_type": "court_post_rollback_verification",
        "acquisition_id": q["acquisition_id"],
        "target": target,
        "host_identity": copy.deepcopy(q["host_identity"]),
        "owner": copy.deepcopy(q["owner"]),
        "verifier": {
            "identity": "independent-verifier:test",
            "independent": True,
            "method": "synthetic-independent-verifier",
            "source": "separate_verifier",
        },
        "verified_at": rollback._quiescence_format_utc(rollback._quiescence_now_utc()),
        "result": "VERIFIED",
        "critical_section_completed": True,
        "protected_images": protected_payload,
        "container_verification": container_payload,
    }
    return rollback.seal_quiescence_evidence(payload)


def valid_release_evidence(context):
    target = rollback.quiescence_target_descriptor(context)
    q = context["quiescence"]
    payload = {
        "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
        "evidence_type": "court_quiescence_release_verification",
        "acquisition_id": q["acquisition_id"],
        "target": target,
        "host_identity": copy.deepcopy(q["host_identity"]),
        "owner": copy.deepcopy(q["owner"]),
        "verifier": {
            "identity": "independent-verifier:test",
            "independent": True,
            "method": "synthetic-independent-verifier",
            "source": "separate_verifier",
        },
        "verified_at": rollback._quiescence_format_utc(rollback._quiescence_now_utc()),
        "result": "VERIFIED",
        "release_action_completed": True,
        "gates_released": list(context["expected_host_gates"]),
        "gates_remaining": [],
        "no_cleanup_admission_control_left": True,
    }
    return rollback.seal_quiescence_evidence(payload)


class FakeQuiescenceControlAdapter(rollback.QuiescenceControlAdapter):
    def __init__(self):
        self.calls = []
        self.fail = {}
        self.host_identity_value = copy.deepcopy(QUIESCENCE_HOST_IDENTITY)
        self.compensation_result = {
            "compensated": True,
            "remaining_gates": [],
            "evidence": "synthetic-partial-compensation",
        }

    def ensure_available(self):
        self.calls.append(("ensure_available", None))

    def _observe(self, name, context, default):
        self.calls.append((name, copy.deepcopy(context.get("quiescence"))))
        effect = self.fail.get(name)
        if effect is not None:
            if isinstance(effect, BaseException):
                raise effect
            if callable(effect):
                return effect(context)
            raise effect
        return copy.deepcopy(default)

    def preflight_target(self, context, host_identity):
        self.calls.append(("preflight_target", copy.deepcopy(context.get("quiescence"))))
        effect = self.fail.get("preflight_target")
        if effect is not None:
            if isinstance(effect, BaseException):
                raise effect
            if callable(effect):
                return effect(context, host_identity)
            raise effect
        if context.get("target_aware_contract_version") != rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION:
            return None
        if context.get("target_descriptor") is not None:
            raise rollback.QuiescenceConfigError(
                "caller-supplied target descriptor rejected during synthetic preflight"
            )
        q = context.get("quiescence") or {}
        return synthetic_target_descriptor(
            context, host_identity, q.get("acquisition_id")
        )

    def host_identity(self, context):
        self.calls.append(("host_identity", copy.deepcopy(context.get("quiescence"))))
        effect = self.fail.get("host_identity")
        if effect is not None:
            if isinstance(effect, BaseException):
                raise effect
            if callable(effect):
                return effect(context)
            raise effect
        return copy.deepcopy(self.host_identity_value)

    def prevent_new_cleanup_admission(self, context):
        return self._observe(
            "prevent_new_cleanup_admission",
            context,
            {"operation_id": "op-prevent-1", "applied": True},
        )

    def verify_control_plane_stopped(self, context):
        return self._observe(
            "verify_control_plane_stopped",
            context,
            {"source": "docker-inspect", "containers_stopped": True},
        )

    def verify_host_cleanup_gates(self, context):
        return self._observe(
            "verify_host_cleanup_gates",
            context,
            {"source": "host-cron-gate", "gates_active": True},
        )

    def inspect_cleanup_processes(self, context):
        return self._observe(
            "inspect_cleanup_processes",
            context,
            {"source": "proc-cgroup", "cleanup_processes_running": 0},
        )

    def drain_admitted_cleanup(self, context):
        return self._observe(
            "drain_admitted_cleanup",
            context,
            {"source": "drain-wait", "completed": True, "pending": []},
        )

    def verify_docker_operations_complete(self, context):
        return self._observe(
            "verify_docker_operations_complete",
            context,
            {"source": "docker-events-inventory", "complete": True},
        )

    def verify_no_unaccounted_cleanup_actors(self, context):
        return self._observe(
            "verify_no_unaccounted_cleanup_actors",
            context,
            {"source": "actor-inventory", "unaccounted": []},
        )

    def compensate_partial_acquisition(self, context, failed_state, reason):
        self.calls.append(
            (
                "compensate_partial_acquisition",
                {"failed_state": failed_state, "reason": reason},
            )
        )
        effect = self.fail.get("compensate_partial_acquisition")
        if effect is not None:
            if isinstance(effect, BaseException):
                raise effect
            if callable(effect):
                return effect(context, failed_state, reason)
            return copy.deepcopy(effect)
        return copy.deepcopy(self.compensation_result)

    def release_cleanup_gates(self, context):
        return self._observe(
            "release_cleanup_gates",
            context,
            {
                "action": "release_cleanup_gates",
                "released_gates": list(context.get("expected_host_gates") or []),
            },
        )


class FakeQuiescenceVerifier(rollback.IndependentQuiescenceVerifier):
    def __init__(
        self,
        *,
        evidence_factory=None,
        post_factory=None,
        release_factory=None,
    ):
        self.evidence_factory = evidence_factory
        self.post_factory = post_factory
        self.release_factory = release_factory
        self.calls = []
        self.fail = {}

    def ensure_available(self):
        self.calls.append(("ensure_available", None))

    def _maybe_fail(self, name, *args):
        effect = self.fail.get(name)
        if effect is not None:
            if isinstance(effect, BaseException):
                raise effect
            if callable(effect):
                return effect(*args)
            raise effect

    def verify_quiescence(self, context, observations):
        self.calls.append(("verify_quiescence", copy.deepcopy(observations)))
        self._maybe_fail("verify_quiescence", context, observations)
        if self.evidence_factory is not None:
            return self.evidence_factory(context, observations)
        return valid_quiescence_evidence(context)

    def verify_post_rollback(self, context, *, protected_images, container_states):
        self.calls.append(
            (
                "verify_post_rollback",
                {
                    "protected_images": copy.deepcopy(protected_images),
                    "container_states": copy.deepcopy(container_states),
                },
            )
        )
        self._maybe_fail(
            "verify_post_rollback", context, protected_images, container_states
        )
        if self.post_factory is not None:
            return self.post_factory(context, protected_images, container_states)
        return valid_post_rollback_evidence(
            context, protected_images, container_states
        )

    def verify_release_complete(self, context, release_observations):
        self.calls.append(
            ("verify_release_complete", copy.deepcopy(release_observations))
        )
        self._maybe_fail("verify_release_complete", context, release_observations)
        if self.release_factory is not None:
            return self.release_factory(context, release_observations)
        return valid_release_evidence(context)


def make_quiescence_test_env(
    tmp,
    *,
    adapter=None,
    verifier=None,
    now_fn=None,
    lease_seconds=300.0,
    evidence_max_age_seconds=300.0,
    lock_timeout=0.2,
):
    store = rollback.QuiescenceStateStore(
        Path(tmp) / "quiescence", lock_timeout=lock_timeout, poll=0.01
    )
    adapter = adapter if adapter is not None else FakeQuiescenceControlAdapter()
    verifier = verifier if verifier is not None else FakeQuiescenceVerifier()
    manager = rollback.QuiescenceManager(
        store,
        adapter,
        verifier,
        lease_seconds=lease_seconds,
        evidence_max_age_seconds=evidence_max_age_seconds,
        now_fn=now_fn,
    )
    context = make_test_quiescence_context()
    return store, adapter, verifier, manager, context


def read_quiescence_state(store):
    return store.load_state()


def release_quiescence_cleanly(manager, lease, context, *, verifier=None):
    protected = {
        svc: {
            "ref": context["protected_images"][svc]["ref"],
            "image_id": context["protected_images"][svc]["image_id"],
            "observed_image_id": context["protected_images"][svc]["image_id"],
        }
        for svc in rollback.ROLLBACK_SERVICES
    }
    container_states = {
        svc: {
            "running": True,
            "status": "running",
            "healthy": True,
            "image_id": context["protected_images"][svc]["image_id"],
            "config_image": context["protected_images"][svc]["ref"],
        }
        for svc in rollback.ROLLBACK_SERVICES
    }
    post = manager.verify_post_rollback(
        lease,
        protected_images=protected,
        container_states=container_states,
    )
    return manager.release(
        lease,
        post_rollback_evidence=post,
        critical_section_completed=True,
    )


class RollbackReleaseUnitTests(unittest.TestCase):
    def setUp(self):
        # Gate 3E Phase 0: the default CLI guard always blocks mutating legacy
        # commands. Historical internal-behavior tests explicitly inject a
        # test-only no-op for this guard; Phase0LegacyRestrictionTests below
        # exercises the unpatched default fail-closed behavior.
        self._phase0_guard_patcher = mock.patch.object(
            rollback,
            "enforce_phase0_legacy_destructive_restriction",
            return_value=None,
        )
        self._phase0_guard_patcher.start()
        self.addCleanup(self._phase0_guard_patcher.stop)

    def test_commit_validation_rejects_mutable_tags_and_short_ids(self):
        good = "7bf27fe9c3bf9ba0af10ac36e328d9b3d808da7c"
        self.assertEqual(rollback.validate_commit(good), good)
        for bad in ("latest", "main", "7bf27fe9", "HEAD", good.upper(), "", good + "x"):
            with self.assertRaises(rollback.RollbackError):
                rollback.validate_commit(bad)

    def test_predeploy_tag_is_deterministic_and_immutable(self):
        commit = "7bf27fe9c3bf9ba0af10ac36e328d9b3d808da7c"
        tag, iso = rollback.make_predeploy_tag("2026-12-16 16:50:27", commit)
        self.assertEqual(tag, "predeploy-20261216T165027Z-7bf27fe9c3bf")
        self.assertEqual(iso, "2026-12-16T16:50:27Z")
        self.assertRegex(tag, rollback.TAG_RE)
        with self.assertRaises(rollback.RollbackError):
            rollback.make_predeploy_tag("not-a-timestamp", commit)

    def test_host_prune_cron_guard_detects_destructive_all_prune(self):
        with tempfile.TemporaryDirectory() as td:
            cron = Path(td) / "docker-image-prune"
            cron.write_text(
                "0 0 * * * root docker image prune -af --filter \"until=24h\"\n",
                encoding="utf-8",
            )
            info = rollback.check_host_prune_cron(cron)
            self.assertFalse(info["safe"])
            self.assertEqual(len(info["unsafe_lines"]), 1)
            with self.assertRaises(rollback.RollbackError):
                rollback.assert_host_prune_safe(cron)

            cron.write_text(
                "0 0 * * * root sleep 5 && docker image prune -f --filter \"until=24h\" > /dev/null 2>&1\n",
                encoding="utf-8",
            )
            info_safe = rollback.check_host_prune_cron(cron)
            self.assertTrue(info_safe["safe"])
            self.assertEqual(rollback.assert_host_prune_safe(cron)["safe"], True)

            cron.write_text(
                "0 0 * * * root docker image prune --all --filter \"until=24h\"\n",
                encoding="utf-8",
            )
            self.assertFalse(rollback.check_host_prune_cron(cron)["safe"])

    def test_restore_override_uses_immutable_tags_and_disables_startup_db_sync(self):
        entry = {
            "project": "k10fyzmeoemrg9agnrr90zfk",
            "deployment_id": 1554,
            "deployment_uuid": "lktfiyrqixuh9yxkcvryc1zr",
            "role": "previous",
            "commit": "83a08ca98a7d3a6a6badbd92a3ba04db05402242",
            "services": {
                "frontend": {
                    "retained_ref": "k10fyzmeoemrg9agnrr90zfk_frontend:predeploy-20261216T163225Z-83a08ca98a7d",
                    "image_id": "sha256:" + "a" * 64,
                },
                "backend": {
                    "retained_ref": "k10fyzmeoemrg9agnrr90zfk_backend:predeploy-20261216T163225Z-83a08ca98a7d",
                    "image_id": "sha256:" + "b" * 64,
                },
            },
        }
        yaml = rollback.generate_override_yaml(entry)
        self.assertIn("image: \"k10fyzmeoemrg9agnrr90zfk_frontend:predeploy-20261216T163225Z-83a08ca98a7d\"", yaml)
        self.assertIn("image: \"k10fyzmeoemrg9agnrr90zfk_backend:predeploy-20261216T163225Z-83a08ca98a7d\"", yaml)
        self.assertEqual(yaml.count("pull_policy: never"), 2)
        self.assertIn('COURTZON_SKIP_STARTUP_DB_SYNC: "1"', yaml)
        self.assertNotIn("mysql:", yaml)
        self.assertNotIn("redis:", yaml)
        self.assertNotIn("build:", yaml)

    def test_manifest_entry_validation_rejects_missing_and_mutable_entries(self):
        bad_entry = {
            "project": "k10fyzmeoemrg9agnrr90zfk",
            "role": "previous",
            "commit": "latest",
            "services": {
                "frontend": {"source_ref": "frontend:latest", "retained_ref": "frontend:latest", "image_id": "bad", "tag": "latest", "repo_digests": []},
                "backend": {"source_ref": "backend:latest", "retained_ref": "backend:latest", "image_id": "bad", "tag": "latest", "repo_digests": []},
            },
        }
        errors = rollback.verify_manifest_entry(bad_entry, "k10fyzmeoemrg9agnrr90zfk", verify_images=False)
        joined = "\n".join(errors)
        self.assertIn("mutable or invalid commit", joined)
        self.assertIn("invalid image_id", joined)
        self.assertIn("invalid immutable tag", joined)
        self.assertIn("missing repo digests", joined)

    def test_select_entry_supports_current_previous_and_deployment_id(self):
        manifest = {
            "deployments": [
                {"deployment_id": 3, "role": "current"},
                {"deployment_id": 2, "role": "previous"},
                {"deployment_id": 1, "role": "previous_2"},
            ]
        }
        self.assertEqual(rollback.select_entry(manifest, "previous", None)["deployment_id"], 2)
        self.assertEqual(rollback.select_entry(manifest, "current", None)["deployment_id"], 3)
        self.assertEqual(rollback.select_entry(manifest, None, 1)["deployment_id"], 1)
        with self.assertRaises(rollback.RollbackError):
            rollback.select_entry(manifest, None, 999)

    def test_retained_tag_creation_refuses_collision_and_verifies_id(self):
        source_ref = f"{PROJECT}_backend:{'c' * 40}"
        retained_ref = f"{PROJECT}_backend:{rollback.make_predeploy_tag('2026-12-17 19:24:54', 'c' * 40)[0]}"
        with mock.patch.object(rollback, "inspect_image", return_value={"id": "sha256:" + "c" * 64}):
            with self.assertRaises(rollback.RollbackError):
                rollback.create_or_verify_retained_tag(
                    source_ref, retained_ref, "sha256:" + "d" * 64
                )
        calls = []
        created = {"value": False}
        def fake_inspect(ref):
            calls.append(("inspect", ref))
            if ref == retained_ref and created["value"]:
                return {"id": "sha256:" + "e" * 64}
            return None
        def fake_docker(args, what):
            calls.append(("docker", args))
            if args[:1] == ["tag"]:
                created["value"] = True
            return mock.Mock(stdout="")
        with mock.patch.object(rollback, "inspect_image", side_effect=fake_inspect), \
             mock.patch.object(rollback, "docker_check", side_effect=fake_docker):
            rollback.create_or_verify_retained_tag(
                source_ref, retained_ref, "sha256:" + "e" * 64
            )
        self.assertIn(("docker", ["tag", source_ref, retained_ref]), calls)

    def test_already_verified_retained_tag_is_idempotent_without_retagging(self):
        expected = "sha256:" + "f" * 64
        source_ref = f"{PROJECT}_backend:{'f' * 40}"
        retained_ref = f"{PROJECT}_backend:{rollback.make_predeploy_tag('2026-12-17 19:24:54', 'f' * 40)[0]}"
        with mock.patch.object(rollback, "inspect_image", return_value={"id": expected}), \
             mock.patch.object(rollback, "docker_check") as dc:
            rollback.create_or_verify_retained_tag(source_ref, retained_ref, expected)
            dc.assert_not_called()

    # --- Gate 1 retention/status/fail-closed tests ---

    def test_retention_values_2_3_4_rejected_and_5_accepted(self):
        self.assertEqual(rollback.REQUIRED_COOLIFY_NON_CURRENT_TAGS, 5)
        self.assertEqual(len(rollback.ROLE_ORDER), 3)

        def fake_psql_for_keep(keep):
            def fake(sql: str) -> str:
                low = sql.lower()
                if "from applications a where a.uuid" in low:
                    return json.dumps({"id": 3, "server_id": 1})
                if "select docker_images_to_keep".lower() in low:
                    return str(keep)
                if "from servers s" in low:
                    return json.dumps({"id": 1})
                if "from server_settings s" in low:
                    return json.dumps(
                        {
                            "id": 1,
                            "server_id": 1,
                            "force_docker_cleanup": True,
                            "docker_cleanup_frequency": "0 0 * * *",
                            "disable_application_image_retention": False,
                        }
                    )
                raise AssertionError(sql)
            return fake

        for keep in (2, 3, 4):
            with self.subTest(keep=keep):
                with mock.patch.object(rollback, "psql_query", side_effect=fake_psql_for_keep(keep)):
                    cfg = rollback.load_coolify_config(PROJECT)
                self.assertFalse(cfg["config_valid"])
                codes = {item["code"] for item in cfg["config_errors"]}
                self.assertIn("docker_images_to_keep_below_required", codes)

        with mock.patch.object(rollback, "psql_query", side_effect=fake_psql_for_keep(5)):
            cfg = rollback.load_coolify_config(PROJECT)
        self.assertTrue(cfg["config_valid"])
        self.assertEqual(cfg["docker_images_to_keep"], 5)
        self.assertEqual(cfg["server_id"], 1)
        self.assertEqual(cfg["config_errors"], [])

    def test_disabled_retention_and_unsupported_cleanup_rejected(self):
        def fake_psql(sql: str) -> str:
            low = sql.lower()
            if "from applications a where a.uuid" in low:
                return json.dumps({"id": 3, "server_id": 1})
            if "select docker_images_to_keep".lower() in low:
                return "5"
            if "from servers s" in low:
                return json.dumps({"id": 1})
            if "from server_settings s" in low:
                return json.dumps(
                    {
                        "id": 1,
                        "server_id": 1,
                        "force_docker_cleanup": False,
                        "docker_cleanup_frequency": "0 5 * * *",
                        "disable_application_image_retention": True,
                    }
                )
            raise AssertionError(sql)

        with mock.patch.object(rollback, "psql_query", side_effect=fake_psql):
            cfg = rollback.load_coolify_config(PROJECT)
        codes = {item["code"] for item in cfg["config_errors"]}
        self.assertIn("application_image_retention_disabled", codes)
        self.assertIn("force_docker_cleanup_disabled", codes)
        self.assertIn("cleanup_frequency_unsupported", codes)

    def test_fixed_three_roles_and_retention_five_do_not_index_out_of_range(self):
        captured = []

        def fake_psql(sql: str) -> str:
            captured.append(sql)
            if "from application_deployment_queues" in sql:
                return "\n".join(
                    f"{d['deployment_id']}|{d['deployment_uuid']}|{d['commit']}|{d['finished_at_raw']}"
                    for d in DEPLOYMENTS
                )
            raise AssertionError(sql)

        with mock.patch.object(rollback, "psql_query", side_effect=fake_psql):
            deployments = rollback.load_coolify_deployments(PROJECT, valid_config(5))
        self.assertEqual(len(deployments), 3)
        self.assertEqual(len(rollback.ROLE_ORDER), 3)
        self.assertTrue(any("limit 3;" in sql for sql in captured))

    def test_unexpected_extra_tags_detected(self):
        entries = [make_entry(role, dep) for role, dep in zip(rollback.ROLE_ORDER, DEPLOYMENTS)]
        tags = repository_tags(entries, extra_tags={"frontend": ["old-unexpected-tag"]})
        refs = [f"{PROJECT}_frontend:{COMMITS[0]}", f"{PROJECT}_backend:{COMMITS[0]}"]
        errors, report = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            container_refs=refs,
            require_all_tags=True,
        )
        codes = {item["code"] for item in errors}
        self.assertIn("unexpected_extra_tags", codes)
        self.assertIn("old-unexpected-tag", report["frontend"]["unexpected_tags"])

    def test_config_mismatch_produces_correct_degraded_status_and_preserves_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            config = valid_config(2)
            config["config_valid"] = False
            config["config_errors"] = [
                rollback.make_error(
                    rollback.STATUS_DEGRADED_CONFIG_MISMATCH,
                    "docker_images_to_keep_below_required",
                    "docker_images_to_keep=2 < required 5",
                )
            ]
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "load_coolify_config", return_value=config), \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_CONFIG_MISMATCH)
            self.assertEqual(status["verdict"], "FAIL")
            self.assertFalse(status["manifest"]["matches_current_state"])
            self.assertIn("docker_images_to_keep_below_required", status["error_codes"])

    def test_missing_previous_2_preserves_manifest_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            missing_ref = f"{PROJECT}_frontend:{COMMITS[2]}"
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(inspect_image=make_inspect_image(missing_refs={missing_ref})) as env, \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            self.assertEqual(env["created_tags"], [])
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_MISSING_IMAGES)
            self.assertEqual(status["verdict"], "FAIL")
            self.assertIn("previous_2", status["missing_roles"])
            self.assertIn(missing_ref, status["missing_tags"])
            self.assertFalse(status["manifest"]["matches_current_state"])

    def test_missing_source_or_retained_tag_does_not_write_false_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = b'{"legacy": true}\n'
            # no existing manifest for first case (should not create one on failure)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            missing_ref = f"{PROJECT}_frontend:{COMMITS[2]}"
            with sync_environment(inspect_image=make_inspect_image(missing_refs={missing_ref})), \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertFalse(manifest_path.exists())
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_MISSING_IMAGES)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            existing = manifest_v1()
            old_bytes = (json.dumps(existing, indent=2, sort_keys=True) + "\n").encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(
                create_tag_side_effect=rollback.RollbackError("simulated tag creation failure")
            ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_MISSING_IMAGES)
            self.assertIn("retained_tag_creation_failed", status["error_codes"])

    def test_metadata_query_failure_preserves_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(
                     rollback,
                     "load_coolify_config",
                     side_effect=rollback.MetadataUnavailableError(
                         "Coolify DB unavailable",
                         details=[
                             rollback.make_error(
                                 rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE,
                                 "coolify_metadata_unavailable",
                                 "Coolify DB unavailable",
                             )
                         ],
                     ),
                 ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE)
            self.assertIn("coolify_metadata_unavailable", status["error_codes"])

    def test_unsafe_host_prune_status_is_fail_closed_without_manifest_write(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with mock.patch.object(
                rollback,
                "assert_host_prune_safe",
                side_effect=rollback.HostPruneUnsafeError("unsafe prune"),
            ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_HOST_PRUNE_UNSAFE)

    def test_status_transitions_deduplicated_and_recovery_emits_transition(self):
        with tempfile.TemporaryDirectory() as td:
            status_path = Path(td) / "status.json"
            manifest_path = Path(td) / "manifest.json"
            degraded = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_DEGRADED_MISSING_IMAGES,
                [
                    rollback.make_error(
                        rollback.STATUS_DEGRADED_MISSING_IMAGES,
                        "retained_image_missing",
                        "frontend missing",
                        role="previous_2",
                        service="frontend",
                        tag="repo:predeploy-x",
                    )
                ],
                config=valid_config(5),
                manifest_valid=False,
            )
            degraded, transition1 = rollback.persist_status(status_path, degraded)
            self.assertIsNotNone(transition1)
            self.assertEqual(degraded["consecutive_failure_count"], 1)

            degraded2 = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_DEGRADED_MISSING_IMAGES,
                [
                    rollback.make_error(
                        rollback.STATUS_DEGRADED_MISSING_IMAGES,
                        "retained_image_missing",
                        "frontend missing",
                        role="previous_2",
                        service="frontend",
                        tag="repo:predeploy-x",
                    )
                ],
                config=valid_config(5),
                manifest_valid=False,
            )
            degraded2, transition2 = rollback.persist_status(status_path, degraded2)
            self.assertIsNone(transition2)
            self.assertEqual(degraded2["consecutive_failure_count"], 2)
            self.assertEqual(degraded2["last_transition_at"], degraded["last_transition_at"])

            healthy = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_HEALTHY,
                [],
                config=valid_config(5),
                manifest_valid=False,
            )
            healthy, transition3 = rollback.persist_status(status_path, healthy)
            self.assertIsNotNone(transition3)
            self.assertEqual(healthy["status"], rollback.STATUS_HEALTHY)
            self.assertEqual(healthy["consecutive_failure_count"], 0)
            self.assertIsNotNone(healthy["last_successful_sync_at"])
            stored = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(stored["status"], rollback.STATUS_HEALTHY)

    def test_v1_manifest_remains_readable(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "manifest.json"
            data = manifest_v1()
            path.write_text(json.dumps(data), encoding="utf-8")
            loaded = rollback.load_manifest(path)
            self.assertEqual(loaded["schema_version"], 1)
            self.assertEqual([entry["role"] for entry in loaded["deployments"]], rollback.ROLE_ORDER)

    def test_v2_manifest_written_only_after_complete_validation_and_previous_preserved(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = (json.dumps(manifest_v1(), indent=2, sort_keys=True) + "\n").encode("utf-8")
            old_sha = hashlib.sha256(old_bytes).hexdigest()
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment() as env, contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, 0)
            self.assertEqual(len(env["created_tags"]), 6)
            new_bytes = manifest_path.read_bytes()
            self.assertNotEqual(new_bytes, old_bytes)
            new_manifest = json.loads(new_bytes.decode("utf-8"))
            self.assertEqual(new_manifest["schema_version"], 2)
            self.assertEqual(
                [entry["role"] for entry in new_manifest["deployments"]],
                rollback.ROLE_ORDER,
            )
            self.assertEqual(new_manifest["policy"]["total_retained_deployments"], 3)
            self.assertEqual(new_manifest["retention"]["required_coolify_non_current_tags"], 5)
            archive = tmp / "evidence" / f"manifest-{old_sha[:16]}.json"
            self.assertTrue(archive.exists())
            self.assertEqual(archive.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_HEALTHY)
            self.assertEqual(status["verdict"], "PASS")
            self.assertTrue(status["manifest"]["matches_current_state"])
            self.assertEqual(status["preserved_manifest"]["sha256"], old_sha)
            self.assertEqual(status["missing_roles"], [])

    def test_select_render_restore_block_unavailable_role_and_config_mismatch(self):
        entries = [make_entry(role, dep) for role, dep in zip(rollback.ROLE_ORDER, DEPLOYMENTS)]
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
            args_select = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=None,
                host_prune_cron=str(tmp / "cron"),
                role="previous_2",
                deployment_id=None,
            )
            args_render = SimpleNamespace(
                **vars(args_select),
                output=str(tmp / "restore.yml"),
            )
            args_restore = SimpleNamespace(
                **vars(args_select),
                compose_project=PROJECT,
                compose_file=str(tmp / "compose.yml"),
                override_file=str(tmp / "restore-restore.yml"),
                evidence_dir=str(tmp / "evidence"),
                apply=False,
                wait_seconds=180,
            )
            failing_eval = {
                "verified": False,
                "errors": ["frontend: retained image missing"],
                "error_items": [
                    rollback.make_error(
                        rollback.STATUS_DEGRADED_MISSING_IMAGES,
                        "retained_image_missing",
                        "frontend: retained image missing",
                        role="previous_2",
                        service="frontend",
                    )
                ],
            }
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(rollback, "evaluate_manifest_entry", return_value=failing_eval):
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_select(args_select)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_render_restore(args_render)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args_restore)
            self.assertFalse((tmp / "restore.yml").exists())
            self.assertFalse((tmp / "restore-restore.yml").exists())

            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(
                     rollback,
                     "require_valid_coolify_config",
                     side_effect=rollback.ConfigMismatchError("config invalid"),
                 ):
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_select(args_select)

    def test_status_check_command_is_machine_readable(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(json.dumps(manifest_v2(entries), indent=2, sort_keys=True) + "\n", encoding="utf-8")
            status_path = tmp / "status.json"
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                check=True,
            )
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, 1)
            parsed_missing = json.loads(out.getvalue())
            self.assertEqual(parsed_missing["error_codes"], ["status_missing"])
            status = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_DEGRADED_MISSING_IMAGES,
                [rollback.make_error(rollback.STATUS_DEGRADED_MISSING_IMAGES, "missing_image", "missing")],
                config=valid_config(5),
                manifest_valid=False,
            )
            rollback.persist_status(status_path, status)
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, 1)
            parsed = json.loads(out.getvalue())
            self.assertEqual(parsed["status"], rollback.STATUS_DEGRADED_MISSING_IMAGES)
            status2 = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_HEALTHY,
                [],
                config=valid_config(5),
                manifest_data=manifest_v2(entries),
                manifest_valid=True,
                manifest_matches_current_state=True,
            )
            rollback.persist_status(status_path, status2)
            out = io.StringIO()
            with manifest_live_environment(entries), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, 0)
            manifest_path.write_text(json.dumps(manifest_v2(entries), sort_keys=True), encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, 1)
            status_path.write_text("{invalid json", encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, 1)

    def test_status_check_rejects_every_degraded_state_code(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                check=True,
            )
            degraded_codes = [
                rollback.STATUS_DEGRADED_CONFIG_MISMATCH,
                rollback.STATUS_DEGRADED_MISSING_IMAGES,
                rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE,
                rollback.STATUS_DEGRADED_HOST_PRUNE_UNSAFE,
                rollback.STATUS_SYNC_FAILED,
                rollback.STATUS_MANIFEST_INVALID,
            ]
            for code in degraded_codes:
                with self.subTest(status=code):
                    status = rollback.make_status_payload(
                        PROJECT,
                        manifest_path,
                        code,
                        [rollback.make_error(code, "test_error", "degraded")],
                        config=valid_config(5),
                        manifest_valid=False,
                    )
                    rollback.persist_status(status_path, status)
                    with contextlib.redirect_stdout(io.StringIO()):
                        rc = rollback.cmd_status(args)
                    self.assertEqual(rc, 1)

    def test_sync_degraded_returns_nonzero_with_quiet_dedup_and_recovery_returns_zero(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = (json.dumps(manifest_v1(), indent=2, sort_keys=True) + "\n").encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            missing_ref = f"{PROJECT}_frontend:{COMMITS[2]}"
            out1 = io.StringIO()
            with sync_environment(inspect_image=make_inspect_image(missing_refs={missing_ref})), \
                 contextlib.redirect_stdout(out1):
                rc1 = rollback.cmd_sync(args)
            self.assertEqual(rc1, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertTrue(out1.getvalue().strip())
            status1 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status1["status"], rollback.STATUS_DEGRADED_MISSING_IMAGES)
            self.assertEqual(status1["consecutive_failure_count"], 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)

            out2 = io.StringIO()
            with sync_environment(inspect_image=make_inspect_image(missing_refs={missing_ref})), \
                 contextlib.redirect_stdout(out2):
                rc2 = rollback.cmd_sync(args)
            self.assertEqual(rc2, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(out2.getvalue(), "")
            status2 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status2["consecutive_failure_count"], 2)
            self.assertEqual(status2["last_transition_at"], status1["last_transition_at"])
            self.assertEqual(manifest_path.read_bytes(), old_bytes)

            out3 = io.StringIO()
            with sync_environment(), contextlib.redirect_stdout(out3):
                rc3 = rollback.cmd_sync(args)
            self.assertEqual(rc3, rollback.EXIT_HEALTHY)
            self.assertTrue(out3.getvalue().strip())
            status3 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status3["status"], rollback.STATUS_HEALTHY)
            self.assertEqual(status3["verdict"], "PASS")
            self.assertEqual(status3["consecutive_failure_count"], 0)
            self.assertNotEqual(manifest_path.read_bytes(), old_bytes)

    def test_sync_status_persistence_failure_returns_distinct_exit_and_preserves_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            missing_ref = f"{PROJECT}_frontend:{COMMITS[2]}"
            with sync_environment(inspect_image=make_inspect_image(missing_refs={missing_ref})), \
                 mock.patch.object(rollback, "persist_status", side_effect=OSError("disk full")), \
                 contextlib.redirect_stdout(io.StringIO()), \
                 contextlib.redirect_stderr(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_STATUS_PERSIST_FAILURE)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)

    def test_sync_unexpected_execution_failure_returns_distinct_nonzero_exit(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "load_coolify_config", side_effect=RuntimeError("unexpected boom")), \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_SYNC_FAILED)

    def test_atomic_writes_preserve_original_on_simulated_interrupted_replace(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            for name in ("manifest.json", "status.json"):
                with self.subTest(name=name):
                    target = tmp / name
                    original = b'{"original": true}\n'
                    target.write_bytes(original)
                    with mock.patch.object(rollback.os, "replace", side_effect=OSError("simulated interruption")):
                        with self.assertRaises(OSError):
                            rollback.write_json_atomic(target, {"new": True})
                    self.assertEqual(target.read_bytes(), original)
                    leftovers = [p for p in tmp.iterdir() if p.name.startswith(f".{name}.")]
                    self.assertEqual(leftovers, [])

    def test_duplicate_aliases_and_tag_cardinality_and_image_integrity_checks(self):
        entries = [make_entry(role, dep) for role, dep in zip(rollback.ROLE_ORDER, DEPLOYMENTS)]
        tags = repository_tags(entries)
        refs = [f"{PROJECT}_frontend:{COMMITS[0]}", f"{PROJECT}_backend:{COMMITS[0]}"]
        errors, report = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            container_refs=refs,
            require_all_tags=True,
        )
        self.assertEqual(errors, [])
        self.assertEqual(report["frontend"]["actual_tag_count"], 6)
        self.assertEqual(report["frontend"]["observed_non_current_tag_rows"], 5)
        self.assertEqual(report["backend"]["actual_tag_count"], 6)

        incomplete_tags = {k: [dict(row) for row in v] for k, v in tags.items()}
        retained_tag = entries[0]["services"]["frontend"]["tag"]
        incomplete_tags[f"{PROJECT}_frontend"] = [
            row for row in incomplete_tags[f"{PROJECT}_frontend"] if row["tag"] != retained_tag
        ]
        missing_errors, _ = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=incomplete_tags,
            container_refs=refs,
            require_all_tags=True,
        )
        self.assertIn("expected_tag_missing", {item["code"] for item in missing_errors})

        base_inspect = make_inspect_image()
        retained_ref = entries[0]["services"]["frontend"]["retained_ref"]

        def mismatched_inspect(ref):
            if ref == retained_ref:
                wrong_id = "sha256:" + "0" * 64
                return {
                    "id": wrong_id,
                    "repo_digests": [f"{PROJECT}_frontend@{wrong_id}"],
                    "created": "2026-12-17T19:24:00Z",
                }
            return base_inspect(ref)

        with mock.patch.object(rollback, "inspect_image", side_effect=mismatched_inspect), \
             mock.patch.object(
                 rollback,
                 "verify_frontend_image",
                 return_value={
                     "index_html_sha256": INDEX_HASH,
                     "index_assets": ["index.js"],
                     "required_files_verified": True,
                 },
             ), \
             mock.patch.object(
                 rollback,
                 "verify_backend_image",
                 side_effect=lambda ref, commit: {
                     "baked_commit": commit,
                     "expected_migration": EXPECTED_MIGRATION,
                     "build_time": "2026-12-17T19:22:00Z",
                     "version": "1.0.0",
                     "required_files_verified": True,
                 },
             ):
            evaluation = rollback.evaluate_manifest_entry(entries[0], PROJECT, verify_images=True)
        codes = {item["code"] for item in evaluation["error_items"]}
        self.assertIn("image_id_mismatch", codes)
        self.assertIn("recorded_repo_digest_missing", codes)


    def test_degraded_preflight_does_not_retag_or_write_false_manifest(self):
        entries = [make_entry(role, dep) for role, dep in zip(rollback.ROLE_ORDER, DEPLOYMENTS)]
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            tags_with_extra = repository_tags(entries, extra_tags={"frontend": ["unexpected-extra-tag"]})
            with sync_environment(list_tags_override=lambda: tags_with_extra) as env, \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(env["created_tags"], [])
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_CONFIG_MISMATCH)
            self.assertIn("unexpected_extra_tags", status["error_codes"])

    # --- Gate 2.6 F-01: historical lifecycle, partial creation and order ---

    def test_historical_tags_allow_rollover_then_recover_after_cleanup(self):
        active = [NEW_DEPLOYMENT, DEPLOYMENTS[0], DEPLOYMENTS[1]]
        history = active + [DEPLOYMENTS[2]]
        historical_entry = make_entry("historical", DEPLOYMENTS[2])
        existing_previous_entries = [
            make_entry("previous", DEPLOYMENTS[0]),
            make_entry("previous_2", DEPLOYMENTS[1]),
        ]
        active_entries = manifest_entries(
            [(role, dep) for role, dep in zip(rollback.ROLE_ORDER, active)]
        )
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(
                deployments=active,
                history=history,
                extra_repository_entries=existing_previous_entries + [historical_entry],
            ) as env, contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(len(env["created_tags"]), 2)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_DEGRADED_CONFIG_MISMATCH)
            self.assertIn("historical_tags_pending_cleanup", status["error_codes"])
            frontend_report = status["repository_state"]["frontend"]
            self.assertEqual(frontend_report["historical_tag_count"], 2)
            self.assertTrue(frontend_report["capacity_pressure"])

            # Coolify cleanup has now removed historical deployment 1570 tags.
            with sync_environment(
                deployments=active,
                history=history,
                extra_repository_entries=active_entries,
            ) as env2, contextlib.redirect_stdout(io.StringIO()):
                rc2 = rollback.cmd_sync(args)
            self.assertEqual(rc2, rollback.EXIT_HEALTHY)
            self.assertEqual(len(env2["created_tags"]), 0)
            new_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(
                [entry["deployment_id"] for entry in new_manifest["deployments"]],
                [NEW_DEPLOYMENT["deployment_id"], DEPLOYMENTS[0]["deployment_id"], DEPLOYMENTS[1]["deployment_id"]],
            )
            status2 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status2["status"], rollback.STATUS_HEALTHY)
            self.assertEqual(status2["repository_state"]["frontend"]["historical_tag_count"], 0)

    def test_historical_tags_with_capacity_pressure_stay_degraded_across_repeats(self):
        active = [NEW_DEPLOYMENT, DEPLOYMENTS[0], DEPLOYMENTS[1]]
        history = active + [DEPLOYMENTS[2]]
        historical_entry = make_entry("historical", DEPLOYMENTS[2])
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            for expected_count in (1, 2):
                with sync_environment(
                    deployments=active,
                    history=history,
                    extra_repository_entries=[historical_entry],
                ) as env, contextlib.redirect_stdout(io.StringIO()):
                    rc = rollback.cmd_sync(args)
                self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
                self.assertEqual(manifest_path.read_bytes(), old_bytes)
                status = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(status["consecutive_failure_count"], expected_count)
                self.assertIn("historical_tags_pending_cleanup", status["error_codes"])
                self.assertEqual(status["manifest"]["matches_current_state"], False)

    def test_historical_tags_with_sufficient_keep_are_reported_not_silently_ignored(self):
        active = [NEW_DEPLOYMENT, DEPLOYMENTS[0], DEPLOYMENTS[1]]
        history = active + [DEPLOYMENTS[2]]
        historical_entry = make_entry("historical", DEPLOYMENTS[2])
        existing_previous_entries = [
            make_entry("previous", DEPLOYMENTS[0]),
            make_entry("previous_2", DEPLOYMENTS[1]),
        ]
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(
                config=valid_config(7),
                deployments=active,
                history=history,
                extra_repository_entries=existing_previous_entries + [historical_entry],
            ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            report = status["repository_state"]["frontend"]
            self.assertEqual(report["historical_tag_count"], 2)
            self.assertEqual(report["projected_non_current_tag_rows"], 7)
            self.assertTrue(all(item["tag"] for item in report["historical_tags_present"]))

    def test_historical_tags_not_strictly_older_than_active_window_fail_closed(self):
        active = [NEW_DEPLOYMENT, DEPLOYMENTS[0], DEPLOYMENTS[1]]
        history = active + [DEPLOYMENTS[2]]
        historical_entry = make_entry("historical", DEPLOYMENTS[2])
        base_inspect = make_inspect_image()

        def inspect_with_tied_history_creation(ref: str):
            meta = base_inspect(ref)
            if meta is not None and (ref.endswith(COMMITS[2]) or ref.endswith(COMMITS[2][:12])):
                meta = dict(meta)
                meta["created"] = created_for_commit(COMMITS[1])
            return meta

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(
                deployments=active,
                history=history,
                inspect_image=inspect_with_tied_history_creation,
                extra_repository_entries=[historical_entry],
            ) as env, contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(env["created_tags"], [])
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertIn("historical_tags_not_older_than_active_window", status["error_codes"])

    def test_partial_alias_creation_preserves_manifest_and_retry_completes(self):
        active = DEPLOYMENTS
        active_entries = manifest_entries()
        call_state = {"count": 0}

        def fail_on_second(source_ref, retained_ref, expected_id):
            call_state["count"] += 1
            if call_state["count"] == 2:
                return rollback.RollbackError("simulated second tag failure")
            return None

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with sync_environment(history=active, create_tag_side_effect=fail_on_second) as env, \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertGreaterEqual(len(env["created_tags"]), 1)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertIn("retained_tag_creation_failed", status["error_codes"])

            with sync_environment(
                history=active,
                extra_repository_entries=active_entries,
            ), contextlib.redirect_stdout(io.StringIO()):
                rc2 = rollback.cmd_sync(args)
            self.assertEqual(rc2, rollback.EXIT_HEALTHY)
            self.assertNotEqual(manifest_path.read_bytes(), old_bytes)

    # --- Gate 2.6 F-02: independent status verification ---

    def _write_healthy_fixture(self, tmp: Path):
        entries = manifest_entries()
        manifest_path = tmp / "manifest.json"
        status_path = tmp / "status.json"
        manifest_bytes = (json.dumps(manifest_v2(entries), indent=2, sort_keys=True) + "\n").encode("utf-8")
        manifest_path.write_bytes(manifest_bytes)
        status = rollback.make_status_payload(
            PROJECT,
            manifest_path,
            rollback.STATUS_HEALTHY,
            [],
            config=valid_config(5),
            manifest_data=manifest_v2(entries),
            manifest_valid=True,
            manifest_matches_current_state=True,
        )
        rollback.persist_status(status_path, status)
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            status=str(status_path),
            host_prune_cron=str(tmp / "cron"),
            check=True,
        )
        return entries, manifest_path, status_path, args

    def test_status_check_detects_missing_image_after_healthy_status(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries, manifest_path, status_path, args = self._write_healthy_fixture(tmp)
            missing_ref = entries[0]["services"]["backend"]["retained_ref"]
            out = io.StringIO()
            with manifest_live_environment(
                entries,
                inspect_image=make_inspect_image(missing_refs={missing_ref}),
            ), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            payload = json.loads(out.getvalue())
            self.assertIn("retained_image_missing", payload["error_codes"])
            self.assertEqual(payload["verdict"], "FAIL")

    def test_status_check_rejects_forged_healthy_claims_for_invalid_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            invalid_entries = json.loads(json.dumps(entries))
            invalid_entries[0]["services"]["frontend"]["retained_ref"] = "--privileged"
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(
                json.dumps(manifest_v2(invalid_entries), indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            status_path = tmp / "status.json"
            status = rollback.make_status_payload(
                PROJECT,
                manifest_path,
                rollback.STATUS_HEALTHY,
                [],
                config=valid_config(5),
                manifest_data=manifest_v2(entries),
                manifest_valid=True,
                manifest_matches_current_state=True,
            )
            rollback.persist_status(status_path, status)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                check=True,
            )
            out = io.StringIO()
            with mock.patch.object(
                rollback,
                "evaluate_existing_manifest_state",
                side_effect=AssertionError("must not live-evaluate an invalid manifest"),
            ), mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("must not invoke Docker for invalid manifest")
            ), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            payload = json.loads(out.getvalue())
            self.assertEqual(payload["verdict"], "FAIL")
            self.assertIn("invalid_retained_ref", payload["error_codes"])

    def test_status_check_rejects_hash_path_stale_and_forged_metadata(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries, manifest_path, status_path, args = self._write_healthy_fixture(tmp)
            good_manifest = manifest_path.read_bytes()
            good_status = json.loads(status_path.read_text(encoding="utf-8"))

            # Malformed manifest bytes after a previously healthy status.
            manifest_path.write_bytes(good_manifest.replace(b"2026-12-17T19:25:09Z", b"2026-12-17T19:25:10Z", 1))
            out = io.StringIO()
            with manifest_live_environment(entries), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertIn("manifest_hash_mismatch", json.loads(out.getvalue())["error_codes"])

            # Malformed metadata / wrong path in status descriptor.
            manifest_path.write_bytes(good_manifest)
            forged = json.loads(json.dumps(good_status))
            forged["manifest"]["path"] = str(tmp / "other-manifest.json")
            forged["last_state_fingerprint"] = rollback.status_semantic_fingerprint(forged)
            status_path.write_text(json.dumps(forged), encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertIn("status_manifest_path_mismatch", json.loads(out.getvalue())["error_codes"])

            # Stale evaluated_at.
            stale = json.loads(json.dumps(good_status))
            stale["evaluated_at"] = "2020-01-01T00:00:00Z"
            stale["last_state_fingerprint"] = rollback.status_semantic_fingerprint(stale)
            status_path.write_text(json.dumps(stale), encoding="utf-8")
            out = io.StringIO()
            with manifest_live_environment(entries), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertIn("status_stale", json.loads(out.getvalue())["error_codes"])

            bad_shape = json.loads(json.dumps(good_status))
            bad_shape["roles"] = []
            bad_shape["last_state_fingerprint"] = rollback.status_semantic_fingerprint(bad_shape)
            status_path.write_text(json.dumps(bad_shape), encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertIn("status_roles_invalid", json.loads(out.getvalue())["error_codes"])

    def test_status_check_rejects_manifest_mismatch_against_coolify_history(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries, manifest_path, status_path, args = self._write_healthy_fixture(tmp)
            stale_history = [NEW_DEPLOYMENT, DEPLOYMENTS[0], DEPLOYMENTS[1]]
            out = io.StringIO()
            with manifest_live_environment(
                entries, history=stale_history
            ), contextlib.redirect_stdout(out):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            payload = json.loads(out.getvalue())
            self.assertIn("manifest_stale_against_coolify_history", payload["error_codes"])

    def test_status_check_does_not_execute_image_contents(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries, manifest_path, status_path, args = self._write_healthy_fixture(tmp)
            with manifest_live_environment(entries) as env, \
                 mock.patch.object(
                     rollback,
                     "verify_backend_image",
                     side_effect=AssertionError("backend image content must not run for status --check"),
                 ) as backend_verify, \
                 mock.patch.object(
                     rollback,
                     "verify_frontend_image",
                     side_effect=AssertionError("frontend image content must not run for status --check"),
                 ) as frontend_verify, \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            backend_verify.assert_not_called()
            frontend_verify.assert_not_called()

    # --- Gate 2.6 F-03: validate manifest/reference before Docker ---

    def test_malicious_manifest_references_rejected_before_any_docker_call(self):
        base_entries = manifest_entries()
        variants = []
        mutated = json.loads(json.dumps(base_entries))
        mutated[0]["services"]["frontend"]["source_ref"] = "evil_frontend:" + "1" * 40
        variants.append(mutated)
        mutated = json.loads(json.dumps(base_entries))
        mutated[0]["services"]["frontend"]["retained_ref"] = "--privileged"
        variants.append(mutated)
        mutated = json.loads(json.dumps(base_entries))
        mutated[0]["services"]["backend"]["retained_ref"] = "registry.example.com/team/" + PROJECT + "_backend:" + base_entries[0]["services"]["backend"]["tag"]
        variants.append(mutated)
        mutated = json.loads(json.dumps(base_entries))
        mutated[1]["role"] = "current"
        variants.append(mutated)
        mutated = json.loads(json.dumps(base_entries))
        mutated[0]["services"]["frontend"]["repo_digests"] = ["bad-digest"]
        variants.append(mutated)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            for index, entries in enumerate(variants):
                path = tmp / f"bad-{index}.json"
                path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
                with mock.patch.object(
                    rollback, "docker_capture", side_effect=AssertionError("docker must not be invoked")
                ), mock.patch.object(
                    rollback, "inspect_image", side_effect=AssertionError("inspect must not be invoked")
                ):
                    with self.assertRaises(rollback.ManifestInvalidError):
                        rollback.load_manifest(path, expected_project=PROJECT)
            bad_path = tmp / "bad-1.json"
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(bad_path),
                host_prune_cron=str(tmp / "cron"),
                role=None,
                deployment_id=None,
            )
            with mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("docker must not be invoked")
            ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_verify(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)

    def test_run_image_helpers_reject_unsafe_references_before_docker(self):
        with mock.patch.object(
            rollback, "docker_capture", side_effect=AssertionError("docker must not be invoked")
        ):
            for bad_ref in ["--privileged", "alpine:latest", "repo:predeploy-x", "https://evil/image"]:
                with self.assertRaises(rollback.RollbackError):
                    rollback.run_image_file(bad_ref, "/app/git-commit.txt")
                with self.assertRaises(rollback.RollbackError):
                    rollback.run_image_shell(bad_ref, "id", "test")
            with self.assertRaises(rollback.RollbackError):
                rollback.run_image_file(
                    f"{PROJECT}_backend:{'1' * 40}", "/app/../etc/passwd"
                )

    # --- Gate 2.6 F-04: hardened verification containers ---

    def test_verification_containers_use_hardened_security_arguments_and_timeout(self):
        valid_ref = f"{PROJECT}_backend:{'1' * 40}"
        for entrypoint_fn, expected_entry in (
            (rollback.run_image_file, "cat"),
            (rollback.run_image_shell, "sh"),
        ):
            with mock.patch.object(
                rollback,
                "docker_capture",
                return_value=subprocess.CompletedProcess([], 0, "ok\n", ""),
            ) as capture:
                if entrypoint_fn is rollback.run_image_file:
                    entrypoint_fn(valid_ref, "/app/git-commit.txt")
                else:
                    entrypoint_fn(valid_ref, "echo ok", "test")
            args = capture.call_args.args[0]
            self.assertEqual(capture.call_args.kwargs.get("timeout"), rollback.DOCKER_VERIFY_TIMEOUT_SECONDS)
            for flag in ("--read-only", "--security-opt", "--user", "--pids-limit", "--memory", "--cpus", "--tmpfs"):
                self.assertIn(flag, args)
            self.assertIn("--network", args)
            self.assertEqual(args[args.index("--network") + 1], "none")
            self.assertEqual(args[args.index("--cap-drop") + 1], "ALL")
            self.assertEqual(args[args.index("--security-opt") + 1], "no-new-privileges")
            self.assertEqual(args[args.index("--user") + 1], rollback.DOCKER_VERIFY_USER)
            self.assertEqual(args[args.index("--entrypoint") + 1], expected_entry)
            self.assertNotIn("--privileged", args)
            joined = " ".join(args)
            self.assertNotIn("docker.sock", joined)
            self.assertNotIn("--volume", args)
            self.assertNotIn("--mount", args)

    def test_docker_capture_uses_sanitized_env_timeout_and_no_shell(self):
        completed = subprocess.CompletedProcess([rollback.DOCKER_BIN, "version"], 0, "ok", "")
        with mock.patch.object(rollback.subprocess, "run", return_value=completed) as run:
            proc = rollback.docker_capture(["version"], timeout=7)
        self.assertEqual(proc.returncode, 0)
        kwargs = run.call_args.kwargs
        self.assertEqual(kwargs["timeout"], 7)
        self.assertEqual(kwargs["env"], rollback.DOCKER_CLI_ENV)
        self.assertNotIn("shell", kwargs)
        self.assertEqual(rollback.DOCKER_BIN, "/usr/bin/docker")
        with mock.patch.object(
            rollback.subprocess,
            "run",
            side_effect=subprocess.TimeoutExpired(cmd="docker", timeout=7),
        ):
            timed_out = rollback.docker_capture(["version"], timeout=7)
        self.assertEqual(timed_out.returncode, 124)
        self.assertIn("timed out", timed_out.stderr)

    # --- Gate 2.6 F-05: locking, pre-write and pre-restore revalidation ---

    @unittest.skipUnless(rollback.fcntl is not None, "POSIX flock required")
    def test_helper_lock_serializes_and_times_out(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            outcome: dict[str, object] = {}
            with rollback.helper_lock(tmp, timeout=1.0, poll=0.02):
                def contender():
                    try:
                        with rollback.helper_lock(tmp, timeout=0.15, poll=0.02):
                            outcome["status"] = "acquired"
                    except Exception as exc:  # noqa: BLE001 - asserted below
                        outcome["status"] = type(exc).__name__
                thread = threading.Thread(target=contender)
                thread.start()
                thread.join(timeout=2.0)
                self.assertFalse(thread.is_alive())
                self.assertEqual(outcome.get("status"), "LockTimeoutError")
            with rollback.helper_lock(tmp, timeout=1.0, poll=0.02):
                pass

    def test_revalidate_restore_target_detects_changed_manifest_identity(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
            compose_file = tmp / "docker-compose.yml"
            compose_file.write_text("services: {}\n", encoding="utf-8")
            override_file = tmp / "override.yml"
            override_file.write_text("services: {}\n", encoding="utf-8")
            stale_entry = json.loads(json.dumps(entries[1]))
            stale_entry["services"]["frontend"]["image_id"] = "sha256:" + "0" * 64
            with self.assertRaises(rollback.MissingImageError):
                rollback.revalidate_restore_target(
                    PROJECT,
                    manifest_path,
                    stale_entry,
                    host_prune_cron=tmp / "cron",
                    config=valid_config(5),
                    compose_file=compose_file,
                    override_file=override_file,
                    compose_sha256=rollback.sha256_file(compose_file),
                    override_sha256=rollback.sha256_file(override_file),
                )

    def test_restore_failed_pre_up_revalidation_stops_before_compose_up(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
            compose_file = tmp / "compose.yml"
            compose_file.write_text("services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8")
            override_file = tmp / "override.yml"
            configured = "\n".join(
                [entries[1]["services"]["frontend"]["retained_ref"], entries[1]["services"]["backend"]["retained_ref"]]
            )
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                host_prune_cron=str(tmp / "cron"),
                role="previous",
                deployment_id=None,
                compose_project=PROJECT,
                compose_file=str(compose_file),
                override_file=str(override_file),
                evidence_dir=str(tmp / "evidence"),
                apply=True,
                wait_seconds=5,
            )
            with mock.patch.object(rollback, "get_active_quiescence_control_adapter", return_value=FakeQuiescenceControlAdapter()), \
                 mock.patch.object(rollback, "get_active_quiescence_verifier", return_value=FakeQuiescenceVerifier()), \
                 mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     return_value={"frontend": [], "backend": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "revalidate_restore_target",
                     side_effect=rollback.MissingImageError("simulated changed image before up"),
                 ), \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     return_value=subprocess.CompletedProcess([], 0, configured + "\n", ""),
                 ) as capture:
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            self.assertEqual(len(capture.call_args_list), 1)
            first_args = capture.call_args_list[0].args[0]
            self.assertEqual(first_args[0], "compose")
            self.assertIn("config", first_args)
            self.assertNotIn("up", first_args)
            evidence_files = list((tmp / "evidence").glob("restore-*.json"))
            self.assertTrue(evidence_files)
            self.assertEqual(json.loads(evidence_files[0].read_text(encoding="utf-8"))["result"], "FAIL")

    def test_sync_prewrite_revalidation_failure_preserves_manifest(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = json.dumps(manifest_v1()).encode("utf-8")
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            prewrite_error = rollback.make_error(
                rollback.STATUS_DEGRADED_MISSING_IMAGES,
                "image_missing_revalidation",
                "image disappeared before manifest write",
            )
            side_effect = [
                ([], {"frontend": {}, "backend": {}}),
                ([], {"frontend": {}, "backend": {}}),
                ([prewrite_error], {"frontend": {}, "backend": {}}),
            ]
            with sync_environment() as env, \
                 mock.patch.object(
                     rollback, "validate_repository_capacity", side_effect=side_effect
                 ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(len(env["created_tags"]), 6)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertIn("image_missing_revalidation", status["error_codes"])

    # --- Gate 2.6 F-06: complete manifest validation and path safety ---

    def test_manifest_structural_validation_rejects_malformed_v1_v2(self):
        entries = manifest_entries()
        valid_v2 = manifest_v2(entries)
        mutations = []
        bad = json.loads(json.dumps(valid_v2))
        del bad["deployments"][0]["services"]
        mutations.append(("missing services", bad))
        bad = json.loads(json.dumps(valid_v2))
        bad["policy"]["total_retained_deployments"] = 4
        mutations.append(("v2 policy mismatch", bad))
        bad = json.loads(json.dumps(valid_v2))
        bad["retention"]["configured_docker_images_to_keep"] = 2
        mutations.append(("v2 retention mismatch", bad))
        bad = json.loads(json.dumps(valid_v2))
        bad["deployments"][0]["deployment_id"] = ["not-an-int"]
        mutations.append(("wrong deployment id type", bad))
        bad = json.loads(json.dumps(valid_v2))
        for entry in bad["deployments"]:
            entry["role"] = "previous"
        mutations.append(("duplicate roles", bad))
        bad = json.loads(json.dumps(valid_v2))
        bad["project"] = "other_project"
        mutations.append(("project mismatch", bad))
        bad_v1 = json.loads(json.dumps(manifest_v1()))
        bad_v1["deployments"][0]["services"]["frontend"]["repo_digests"] = []
        mutations.append(("v1 invalid entry", bad_v1))
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            for label, data in mutations:
                with self.subTest(label=label):
                    path = tmp / f"{label.replace(' ', '-')}.json"
                    path.write_text(json.dumps(data), encoding="utf-8")
                    with self.assertRaises(rollback.ManifestInvalidError):
                        rollback.load_manifest(path, expected_project=PROJECT)
            # Path traversal / symlink-safe path validation.
            with self.assertRaises(rollback.RollbackError):
                rollback.validate_state_file_path(tmp / "a" / ".." / "manifest.json", "manifest")

    def test_previous_v2_manifest_without_gate26_optional_policy_fields_remains_readable(self):
        entries = manifest_entries()
        old_style = manifest_v2(entries)
        old_style["policy"].pop("historical_tag_policy", None)
        old_style["policy"].pop("history_query_limit", None)
        old_style["retention"].pop("historical_tag_policy", None)
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "manifest.json"
            path.write_text(json.dumps(old_style), encoding="utf-8")
            loaded = rollback.load_manifest(path, expected_project=PROJECT)
        self.assertEqual(loaded["schema_version"], 2)
        self.assertEqual(len(loaded["deployments"]), 3)

    def test_sync_with_malformed_manifest_preserves_bytes_and_skips_docker(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            status_path = tmp / "status.json"
            old_bytes = b'{"schema_version": 2, "project": "broken"}\n'
            manifest_path.write_bytes(old_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            with mock.patch.object(
                rollback, "assert_host_prune_safe", side_effect=AssertionError("must not run after invalid manifest")
            ), mock.patch.object(
                rollback, "load_coolify_config", side_effect=AssertionError("must not run after invalid manifest")
            ), mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("must not invoke Docker")
            ), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_sync(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(manifest_path.read_bytes(), old_bytes)
            status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status["status"], rollback.STATUS_MANIFEST_INVALID)
            self.assertFalse(status["manifest"]["valid"])

    # --- Gate 2.6 F-07: consistent exit-code behavior ---

    def test_main_exit_codes_and_status_without_check_missing(self):
        with mock.patch.object(
            rollback, "cmd_verify", side_effect=rollback.ConfigMismatchError("config bad")
        ):
            self.assertEqual(rollback.main(["verify"]), rollback.EXIT_DEGRADED_PERSISTED)
        with mock.patch.object(
            rollback, "cmd_verify", side_effect=rollback.RollbackError("unexpected helper error")
        ):
            self.assertEqual(rollback.main(["verify"]), rollback.EXIT_INVALID_OR_UNEXPECTED)
        with mock.patch.object(
            rollback, "cmd_verify", side_effect=RuntimeError("raw unexpected")
        ):
            self.assertEqual(rollback.main(["verify"]), rollback.EXIT_INVALID_OR_UNEXPECTED)
        with mock.patch.object(
            rollback, "cmd_verify", side_effect=rollback.LockTimeoutError("busy")
        ):
            self.assertEqual(rollback.main(["verify"]), rollback.EXIT_INVALID_OR_UNEXPECTED)
        with self.assertRaises(SystemExit) as cm:
            rollback.main(["unknown-command"])
        self.assertEqual(cm.exception.code, 2)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(tmp / "manifest.json"),
                status=str(tmp / "status.json"),
                host_prune_cron=str(tmp / "cron"),
                check=False,
            )
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(rollback.cmd_status(args), rollback.EXIT_DEGRADED_PERSISTED)

    def test_quiet_does_not_change_degraded_exit_code(self):
        missing_ref = f"{PROJECT}_frontend:{COMMITS[2]}"
        for quiet in (False, True):
            with self.subTest(quiet=quiet), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                manifest_path = tmp / "manifest.json"
                status_path = tmp / "status.json"
                manifest_path.write_bytes(json.dumps(manifest_v1()).encode("utf-8"))
                args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    manifest=str(manifest_path),
                    status=str(status_path),
                    host_prune_cron=str(tmp / "cron"),
                    quiet=quiet,
                )
                out = io.StringIO()
                with sync_environment(
                    inspect_image=make_inspect_image(missing_refs={missing_ref})
                ), contextlib.redirect_stdout(out):
                    rc = rollback.cmd_sync(args)
                self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
                self.assertTrue(out.getvalue().strip())

    # --- Gate 2.6 R-01: observable current image/tag protection ---

    def test_current_source_in_use_requires_running_project_service_identity(self):
        entries = manifest_entries()
        tags = repository_tags(entries)
        good = running_containers_for(entries)
        errors, report = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            running_containers=good,
            historical_tags={},
            require_all_tags=True,
        )
        self.assertEqual(errors, [])
        self.assertTrue(report["frontend"]["current_source_in_use"])
        self.assertEqual(report["frontend"]["current_source_evidence_mode"], "running_project_container")

        stopped = [dict(item) for item in good]
        for item in stopped:
            item["running"] = False
        errors_stopped, _ = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            running_containers=stopped,
            historical_tags={},
            require_all_tags=True,
        )
        self.assertIn("current_source_tag_not_in_use", {e["code"] for e in errors_stopped})

        wrong_service = [dict(item, service="wrong") for item in good]
        errors_service, _ = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            running_containers=wrong_service,
            historical_tags={},
            require_all_tags=True,
        )
        self.assertIn("current_source_tag_not_in_use", {e["code"] for e in errors_service})

        wrong_ref = [dict(item) for item in good]
        for item in wrong_ref:
            item["config_image"] = item["config_image"].replace(":", ":other-", 1)
        errors_ref, _ = rollback.validate_repository_capacity(
            PROJECT,
            entries,
            valid_config(5),
            repository_tags=tags,
            running_containers=wrong_ref,
            historical_tags={},
            require_all_tags=True,
        )
        self.assertIn("current_source_tag_not_in_use", {e["code"] for e in errors_ref})

    def test_list_running_project_containers_filters_labels_and_reads_running_state(self):
        def fake_capture(args, timeout=None):
            if args[0] == "ps":
                return subprocess.CompletedProcess(args, 0, "cid1\ncid2\n", "")
            if args[0] == "inspect":
                cid = args[1]
                if cid == "cid1":
                    line = f"cid1|{image_id(COMMITS[0], 'frontend')}|{PROJECT}_frontend:{COMMITS[0]}|true|frontend"
                else:
                    line = f"cid2|{image_id(COMMITS[0], 'backend')}|{PROJECT}_backend:{COMMITS[0]}|false|backend"
                return subprocess.CompletedProcess(args, 0, line + "\n", "")
            raise AssertionError(args)

        with mock.patch.object(rollback, "docker_capture", side_effect=fake_capture):
            containers = rollback.list_running_project_containers(PROJECT)
        self.assertEqual(len(containers), 2)
        self.assertEqual(containers[0]["service"], "frontend")
        self.assertTrue(containers[0]["running"])
        self.assertEqual(containers[1]["service"], "backend")
        self.assertFalse(containers[1]["running"])

    # --- Gate 2.6 R-02: Coolify application-to-server relationship ---

    def _config_psql(
        self,
        app_obj,
        settings_rows,
        keep="5",
        destination_obj=None,
        queried=None,
        server_exists=True,
        server_duplicate=False,
        destination_duplicate=False,
        server_rows_override=None,
    ):
        def fake(sql: str) -> str:
            low = sql.lower()
            if queried is not None:
                queried.append(sql)
            if "from applications a where a.uuid" in low:
                return json.dumps(app_obj)
            if "select docker_images_to_keep" in low:
                return keep
            if "from server_settings s" in low:
                return "\n".join(json.dumps(row) for row in settings_rows)
            if "from standalone_dockers d" in low or "from destinations d" in low:
                if destination_obj is None:
                    raise rollback.RollbackError("table/row unavailable")
                if destination_duplicate:
                    return json.dumps(destination_obj) + "\n" + json.dumps(destination_obj)
                return json.dumps(destination_obj)
            if "from servers s" in low:
                if server_rows_override is not None:
                    return "\n".join(json.dumps(row) for row in server_rows_override)
                if not server_exists:
                    return ""
                if "s.id=" in sql:
                    server_id_text = sql.split("s.id=", 1)[1].split(";", 1)[0]
                    server_id = int(server_id_text)
                else:
                    server_id = 0
                row = {"id": server_id}
                if server_duplicate:
                    return json.dumps(row) + "\n" + json.dumps(row)
                return json.dumps(row)
            raise AssertionError(sql)
        return fake

    def test_server_selection_uses_application_server_and_rejects_first_fallback(self):
        rows = [
            {
                "id": 1,
                "server_id": 1,
                "force_docker_cleanup": False,
                "docker_cleanup_frequency": "0 5 * * *",
                "disable_application_image_retention": True,
            },
            {
                "id": 2,
                "server_id": 2,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            },
        ]
        fake = self._config_psql({"id": 3, "server_id": 2}, rows)
        with mock.patch.object(rollback, "psql_query", side_effect=fake):
            cfg = rollback.load_coolify_config(PROJECT)
        self.assertEqual(cfg["server_id"], 2)
        self.assertTrue(cfg["config_valid"])

        # Missing application server association must fail closed and not pick server 1.
        queried: list[str] = []
        fake_missing = self._config_psql({"id": 3}, rows, queried=queried)
        with mock.patch.object(rollback, "psql_query", side_effect=fake_missing):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_application_server_unresolved", {e["code"] for e in cm.exception.details})
        self.assertFalse(any("server_settings" in sql for sql in queried))

        # Application server exists but has no matching server_settings row.
        fake_no_row = self._config_psql({"id": 3, "server_id": 9}, rows)
        with mock.patch.object(rollback, "psql_query", side_effect=fake_no_row):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm2:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_missing", {e["code"] for e in cm2.exception.details})

        # Ambiguous duplicate settings for the selected server.
        duplicate_rows = rows + [dict(rows[1])]
        fake_duplicate = self._config_psql({"id": 3, "server_id": 2}, duplicate_rows)
        with mock.patch.object(rollback, "psql_query", side_effect=fake_duplicate):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm3:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_ambiguous", {e["code"] for e in cm3.exception.details})

        # Mixed schema rows without server_id are ambiguous.
        mixed_rows = rows + [{"id": 3, "force_docker_cleanup": True, "docker_cleanup_frequency": "0 0 * * *", "disable_application_image_retention": False}]
        fake_mixed = self._config_psql({"id": 3, "server_id": 2}, mixed_rows)
        with mock.patch.object(rollback, "psql_query", side_effect=fake_mixed):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm4:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_ambiguous", {e["code"] for e in cm4.exception.details})

    def test_server_selection_supports_destination_relationship(self):
        rows = [
            {
                "id": 3,
                "server_id": 3,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        fake = self._config_psql(
            {"id": 3, "destination_id": 7},
            rows,
            destination_obj={"id": 7, "server_id": 3},
        )
        with mock.patch.object(rollback, "psql_query", side_effect=fake):
            cfg = rollback.load_coolify_config(PROJECT)
        self.assertEqual(cfg["server_id"], 3)
        self.assertTrue(cfg["config_valid"])

    # --- Gate 2.6 R-03: atomic override writes ---

    def test_atomic_override_write_failure_preserves_existing_file(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            target = tmp / "restore-previous.override.yml"
            original = b"services:\n  frontend:\n    image: old\n"
            target.write_bytes(original)
            with mock.patch.object(
                rollback.os, "replace", side_effect=OSError("simulated replace failure")
            ):
                with self.assertRaises(OSError):
                    rollback.write_text_atomic_safe(target, "services:\n  frontend:\n    image: new\n")
            self.assertEqual(target.read_bytes(), original)
            leftovers = [p for p in tmp.iterdir() if p.name.startswith(f".{target.name}.")]
            self.assertEqual(leftovers, [])

    def test_render_restore_atomic_write_preserves_existing_override_on_failure(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
            output = tmp / "restore-previous.override.yml"
            original = b"old override\n"
            output.write_bytes(original)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=None,
                host_prune_cron=str(tmp / "cron"),
                role="previous",
                deployment_id=None,
                output=str(output),
            )
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback.os, "replace", side_effect=OSError("simulated write failure")
                 ):
                with self.assertRaises(OSError):
                    rollback.cmd_render_restore(args)
            self.assertEqual(output.read_bytes(), original)


    # --- Gate 3B R-02: zero-based Coolify identifier compatibility ---

    def test_r02_non_negative_and_positive_identifier_parsing(self):
        for value, expected in ((0, 0), ("0", 0), (3, 3), ("3", 3), (" 4 ", 4)):
            with self.subTest(valid_value=value):
                self.assertEqual(rollback._non_negative_int(value), expected)
        for bad in (True, False, -1, "-1", "1.0", 1.0, 0.0, "1e2", None, "", "abc", [], {}):
            with self.subTest(invalid_non_negative=bad):
                self.assertIsNone(rollback._non_negative_int(bad))
        self.assertIsNone(rollback._positive_int(0))
        self.assertIsNone(rollback._positive_int("0"))
        self.assertIsNone(rollback._positive_int(True))
        self.assertIsNone(rollback._positive_int(1.5))
        self.assertEqual(rollback._positive_int(2), 2)
        self.assertEqual(rollback._positive_int("2"), 2)

    def test_r02_zero_based_production_equivalent_association_resolves(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": 0,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        app = {
            "id": 3,
            "uuid": PROJECT,
            "destination_type": "App\\Models\\StandaloneDocker",
            "destination_id": 0,
        }
        destination = {"id": 0, "uuid": "sr0q74cfy4akjfdvi1axnhaz", "name": "coolify", "server_id": 0}
        queried: list[str] = []
        fake = self._config_psql(
            app,
            settings_rows,
            keep="5",
            destination_obj=destination,
            queried=queried,
        )
        with mock.patch.object(rollback, "psql_query", side_effect=fake):
            cfg = rollback.load_coolify_config(PROJECT)
        self.assertEqual(cfg["app_id"], 3)
        self.assertEqual(cfg["server_id"], 0)
        self.assertTrue(cfg["config_valid"])
        self.assertTrue(any("from standalone_dockers d where d.id=0" in sql for sql in queried))
        self.assertTrue(any("from servers s where s.id=0" in sql for sql in queried))
        self.assertTrue(any("from server_settings s" in sql for sql in queried))

    def test_r02_zero_based_numeric_string_identifiers_resolve(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": "0",
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        app = {
            "id": "3",
            "uuid": PROJECT,
            "destination_type": "StandaloneDocker",
            "destination_id": "0",
        }
        destination = {"id": "0", "server_id": "0"}
        fake = self._config_psql(app, settings_rows, destination_obj=destination)
        with mock.patch.object(rollback, "psql_query", side_effect=fake):
            cfg = rollback.load_coolify_config(PROJECT)
        self.assertEqual(cfg["app_id"], 3)
        self.assertEqual(cfg["server_id"], 0)
        self.assertTrue(cfg["config_valid"])

    def test_r02_missing_destination_server_settings_fail_closed(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": 0,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        app = {"id": 3, "destination_id": 0, "destination_type": "App\\Models\\StandaloneDocker"}
        queried: list[str] = []
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(app, settings_rows, destination_obj=None, queried=queried),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_application_server_unresolved", {e["code"] for e in cm.exception.details})
        self.assertFalse(any("from servers s" in sql for sql in queried))
        self.assertFalse(any("from server_settings s" in sql for sql in queried))

        queried = []
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                app,
                settings_rows,
                destination_obj={"id": 0, "server_id": 0},
                queried=queried,
                server_exists=False,
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm2:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_missing", {e["code"] for e in cm2.exception.details})
        self.assertFalse(any("from server_settings s" in sql for sql in queried))

        rows_other_server = [
            {
                "id": 1,
                "server_id": 1,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                app,
                rows_other_server,
                destination_obj={"id": 0, "server_id": 0},
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm3:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_missing", {e["code"] for e in cm3.exception.details})

        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                {"id": 3, "server_id": 9},
                settings_rows,
                server_exists=False,
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm4:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_missing", {e["code"] for e in cm4.exception.details})

    def test_r02_duplicate_or_ambiguous_associations_fail_closed(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": 0,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        app = {"id": 3, "destination_id": 0, "destination_type": "App\\Models\\StandaloneDocker"}
        dest = {"id": 0, "server_id": 0}
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                app, settings_rows, destination_obj=dest, destination_duplicate=True
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_application_server_ambiguous", {e["code"] for e in cm.exception.details})

        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                app, settings_rows, destination_obj=dest, server_duplicate=True
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm2:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_ambiguous", {e["code"] for e in cm2.exception.details})

        duplicate_settings = settings_rows + [dict(settings_rows[0])]
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(app, duplicate_settings, destination_obj=dest),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm3:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_ambiguous", {e["code"] for e in cm3.exception.details})

    def test_r02_invalid_zero_based_identifiers_fail_closed(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": 0,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        dest = {"id": 0, "server_id": 0}
        for bad in (-1, "-1", "abc", True, False, None, 1.5, "1.0"):
            with self.subTest(bad_destination_id=bad):
                app = {"id": 3, "destination_id": bad, "destination_type": "App\\Models\\StandaloneDocker"}
                with mock.patch.object(
                    rollback,
                    "psql_query",
                    side_effect=self._config_psql(app, settings_rows, destination_obj=dest),
                ):
                    with self.assertRaises(rollback.MetadataUnavailableError):
                        rollback.load_coolify_config(PROJECT)
        for bad in (-1, "-1", "abc", True, False, None, 1.5, "1.0"):
            with self.subTest(bad_destination_server_id=bad):
                app = {"id": 3, "destination_id": 0, "destination_type": "App\\Models\\StandaloneDocker"}
                with mock.patch.object(
                    rollback,
                    "psql_query",
                    side_effect=self._config_psql(
                        app,
                        settings_rows,
                        destination_obj={"id": 0, "server_id": bad},
                    ),
                ):
                    with self.assertRaises(rollback.MetadataUnavailableError):
                        rollback.load_coolify_config(PROJECT)
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                {"id": 3, "server_id": None, "destination_id": 0}, settings_rows, destination_obj=dest
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError):
                rollback.load_coolify_config(PROJECT)
        bad_settings_rows = [
            {
                "id": 1,
                "server_id": "bad",
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql({"id": 3, "destination_id": 0}, bad_settings_rows, destination_obj=dest),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError):
                rollback.load_coolify_config(PROJECT)

    def test_r02_unknown_destination_type_missing_schema_and_mismatch_fail_closed(self):
        settings_rows = [
            {
                "id": 1,
                "server_id": 0,
                "force_docker_cleanup": True,
                "docker_cleanup_frequency": "0 0 * * *",
                "disable_application_image_retention": False,
            }
        ]
        dest = {"id": 0, "server_id": 0}
        queried: list[str] = []
        unknown_app = {
            "id": 3,
            "destination_id": 0,
            "destination_type": "App\\Models\\UnknownDestination",
        }
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                unknown_app, settings_rows, destination_obj=dest, queried=queried
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_destination_type_unsupported", {e["code"] for e in cm.exception.details})
        self.assertFalse(any("standalone_dockers" in sql or "destinations" in sql for sql in queried))

        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql(
                {"id": 3, "destination_id": 0}, settings_rows, destination_obj=dest, server_rows_override=[{"id": 7}]
            ),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm2:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_missing", {e["code"] for e in cm2.exception.details})

        legacy_bad = [{"id": "bad", "force_docker_cleanup": True, "docker_cleanup_frequency": "0 0 * * *", "disable_application_image_retention": False}]
        with mock.patch.object(
            rollback,
            "psql_query",
            side_effect=self._config_psql({"id": 3, "destination_id": 0}, legacy_bad, destination_obj=dest),
        ):
            with self.assertRaises(rollback.MetadataUnavailableError) as cm3:
                rollback.load_coolify_config(PROJECT)
        self.assertIn("coolify_server_settings_ambiguous", {e["code"] for e in cm3.exception.details})

    # --- Gate 3B MIG-01: status-only/tag-neutral migration and evaluation ---

    def _status_refresh_args(self, tmp: Path, manifest_path: Path, status_path: Path | None = None):
        return SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            status=str(status_path) if status_path is not None else None,
            host_prune_cron=str(tmp / "cron"),
        )

    def _run_status_refresh(self, args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = rollback.cmd_status_refresh(args)
        return rc, json.loads(out.getvalue())

    def test_status_refresh_valid_v1_and_v2_manifests_without_mutation(self):
        for label, builder in (("v1", manifest_v1), ("v2", manifest_v2)):
            with self.subTest(schema=label), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                entries = manifest_entries()
                manifest_data = builder(entries)
                manifest_bytes = (json.dumps(manifest_data, indent=2, sort_keys=True) + "\n").encode("utf-8")
                manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
                manifest_path = tmp / "manifest.json"
                manifest_path.write_bytes(manifest_bytes)
                status_path = tmp / "status.json"
                args = self._status_refresh_args(tmp, manifest_path, status_path)
                with manifest_live_environment(entries), \
                     mock.patch.object(
                         rollback, "create_or_verify_retained_tag",
                         side_effect=AssertionError("status refresh must never create/verify tags"),
                     ), \
                     mock.patch.object(
                         rollback, "compose_command",
                         side_effect=AssertionError("status refresh must never invoke compose"),
                     ), \
                     mock.patch.object(
                         rollback, "collect_compose_container_states",
                         side_effect=AssertionError("status refresh must never inspect/recreate compose containers"),
                     ), \
                     mock.patch.object(
                         rollback, "docker_capture",
                         side_effect=AssertionError("status refresh must not invoke Docker mutation subprocesses"),
                     ), \
                     mock.patch.object(
                         rollback, "run_image_file",
                         side_effect=AssertionError("status refresh must not execute image files"),
                     ), \
                     mock.patch.object(
                         rollback, "run_image_shell",
                         side_effect=AssertionError("status refresh must not execute image shells"),
                     ):
                    rc, payload = self._run_status_refresh(args)
                self.assertEqual(rc, rollback.EXIT_HEALTHY)
                self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
                self.assertTrue(payload["manifest_unchanged"])
                self.assertEqual(payload["manifest_sha256_before"], manifest_sha)
                self.assertEqual(payload["manifest_sha256_after"], manifest_sha)
                self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
                self.assertIsNone(payload["preserved_status"])
                self.assertFalse(payload["idempotent_noop"])
                self.assertTrue(payload["status_persisted"])
                stored = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(stored["schema_version"], rollback.STATUS_SCHEMA_VERSION)
                self.assertEqual(stored["schema_version"], 2)
                self.assertEqual(stored["status"], rollback.STATUS_HEALTHY)
                self.assertEqual(stored["migration"]["mode"], "status-only")
                self.assertEqual(stored["migration"]["manifest_sha256"], manifest_sha)
                self.assertEqual(stored["migration"]["preserved_status"], None)
                self.assertEqual(
                    rollback.validate_status_payload_structure(stored, PROJECT, manifest_path), []
                )

    def test_status_refresh_missing_1570_is_degraded_never_healthy_no_tag_creation(self):
        entries = manifest_entries()
        manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
        manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
        missing_refs = set()
        for svc in rollback.ROLLBACK_SERVICES:
            item = entries[2]["services"][svc]
            missing_refs.add(item["source_ref"])
            missing_refs.add(item["retained_ref"])
        tags = repository_tags(entries)
        for svc in rollback.ROLLBACK_SERVICES:
            repo = f"{PROJECT}_{svc}"
            missing_previous2_tags = {entries[2]["services"][svc]["tag"], entries[2]["commit"]}
            tags[repo] = [row for row in tags[repo] if row["tag"] not in missing_previous2_tags]
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            args = self._status_refresh_args(tmp, manifest_path, status_path)
            with manifest_live_environment(
                entries,
                inspect_image=make_inspect_image(missing_refs=missing_refs),
                repository_tags_override=tags,
            ), \
                 mock.patch.object(
                     rollback, "create_or_verify_retained_tag",
                     side_effect=AssertionError("status refresh must never create retained aliases"),
                 ), \
                 mock.patch.object(
                     rollback, "compose_command",
                     side_effect=AssertionError("status refresh must never invoke compose"),
                 ), \
                 mock.patch.object(
                     rollback, "docker_capture",
                     side_effect=AssertionError("status refresh must not mutate Docker"),
                 ):
                rc, payload = self._run_status_refresh(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_DEGRADED)
            self.assertNotEqual(payload["status"], rollback.STATUS_HEALTHY)
            self.assertEqual(payload["verdict"], "FAIL")
            self.assertIn("retained_image_missing", payload["error_codes"])
            self.assertIn("source_image_missing", payload["error_codes"])
            self.assertTrue(payload["manifest_unchanged"])
            self.assertEqual(payload["manifest_sha256_before"], manifest_sha)
            self.assertEqual(payload["manifest_sha256_after"], manifest_sha)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            stored = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(stored["verdict"], "FAIL")
            self.assertNotEqual(stored["status"], rollback.STATUS_HEALTHY)

    def test_status_refresh_missing_status_only_generated_by_explicit_command(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            status_args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
                check=True,
            )
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(rollback.cmd_status(status_args), rollback.EXIT_DEGRADED_PERSISTED)
            self.assertFalse(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            with manifest_live_environment(entries):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
            self.assertTrue(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_status_refresh_archives_existing_status_exact_bytes_and_bumps_schema(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            old_status = {
                "schema_version": 1,
                "project": PROJECT,
                "status": "HEALTHY",
                "verdict": "PASS",
                "legacy_marker": "preserve-me-exactly",
            }
            old_bytes = (json.dumps(old_status, indent=2, sort_keys=True) + "\n").encode("utf-8")
            old_sha = hashlib.sha256(old_bytes).hexdigest()
            status_path.write_bytes(old_bytes)
            with manifest_live_environment(entries):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
            archive = tmp / "evidence" / f"status-{old_sha[:16]}.json"
            self.assertTrue(archive.is_file())
            self.assertEqual(archive.read_bytes(), old_bytes)
            self.assertEqual(payload["preserved_status"]["path"], str(archive))
            self.assertEqual(payload["preserved_status"]["sha256"], old_sha)
            stored = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(stored["schema_version"], rollback.STATUS_SCHEMA_VERSION)
            self.assertEqual(stored["migration"]["preserved_status"]["sha256"], old_sha)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_status_refresh_archive_collision_fails_closed_without_overwrite(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            old_bytes = b'{"legacy": "status-bytes"}\n'
            old_sha = hashlib.sha256(old_bytes).hexdigest()
            status_path.write_bytes(old_bytes)
            evidence = tmp / "evidence"
            evidence.mkdir()
            collision = evidence / f"status-{old_sha[:16]}.json"
            collision.write_bytes(b"conflicting archive bytes")
            with manifest_live_environment(entries):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_STATUS_PERSIST_FAILURE)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_PERSISTENCE_FAILURE)
            self.assertEqual(status_path.read_bytes(), old_bytes)
            self.assertEqual(collision.read_bytes(), b"conflicting archive bytes")
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertFalse(payload["status_persisted"])

    def test_status_refresh_atomic_persistence_failure_preserves_status_and_manifest(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            old_bytes = b'{"old": true}\n'
            status_path.write_bytes(old_bytes)
            real_replace = os.replace

            def fail_status_replace(src, dst):
                if Path(dst) == status_path:
                    raise OSError("simulated status replace failure")
                return real_replace(src, dst)

            with manifest_live_environment(entries), \
                 mock.patch.object(rollback.os, "replace", side_effect=fail_status_replace):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_STATUS_PERSIST_FAILURE)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_PERSISTENCE_FAILURE)
            self.assertEqual(status_path.read_bytes(), old_bytes)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            leftovers = [p for p in tmp.iterdir() if p.name.startswith(".status.json.")]
            self.assertEqual(leftovers, [])

    def test_status_refresh_lock_timeout_prevents_writes(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            args = self._status_refresh_args(tmp, manifest_path, status_path)
            with mock.patch.object(
                rollback, "helper_lock", side_effect=rollback.LockTimeoutError("busy helper lock")
            ), mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("lock timeout must not touch Docker")
            ):
                rc, payload = self._run_status_refresh(args)
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_INVALID)
            self.assertIn("helper_lock_timeout", payload["error_codes"])
            self.assertFalse(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_status_refresh_malformed_manifest_causes_no_writes(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            malformed = b'{"schema_version": 2, "project": "broken"}\n'
            manifest_path.write_bytes(malformed)
            status_path = tmp / "status.json"
            old_status = b'{"legacy": "untouched"}\n'
            status_path.write_bytes(old_status)
            with mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("malformed manifest must not touch Docker")
            ), mock.patch.object(
                rollback, "create_or_verify_retained_tag",
                side_effect=AssertionError("malformed manifest must not create tags"),
            ), mock.patch.object(
                rollback, "compose_command",
                side_effect=AssertionError("malformed manifest must not invoke compose"),
            ):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_INVALID)
            self.assertEqual(manifest_path.read_bytes(), malformed)
            self.assertEqual(status_path.read_bytes(), old_status)
            self.assertFalse((tmp / "evidence").exists())
            self.assertFalse((tmp / ".courtzon-rollback.lock").exists())

    def test_status_refresh_path_traversal_and_symlink_attempts_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            traversal_manifest = Path(str(tmp / "nested" / ".." / "manifest.json"))
            args = self._status_refresh_args(tmp, traversal_manifest, status_path)
            with mock.patch.object(
                rollback, "docker_capture", side_effect=AssertionError("path traversal must not touch Docker")
            ):
                rc, payload = self._run_status_refresh(args)
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_INVALID)
            self.assertFalse(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

            link_manifest = tmp / "manifest-link.json"
            try:
                os.symlink(manifest_path, link_manifest)
            except (OSError, NotImplementedError):
                self.skipTest("symlink creation unavailable in this environment")
            rc2, payload2 = self._run_status_refresh(
                self._status_refresh_args(tmp, link_manifest, status_path)
            )
            self.assertEqual(rc2, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(payload2["result"], rollback.STATUS_REFRESH_RESULT_INVALID)
            self.assertFalse(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

            real_status = tmp / "real-status.json"
            real_status.write_bytes(b'{"legacy": "status"}\n')
            link_status = tmp / "status-link.json"
            try:
                os.symlink(real_status, link_status)
            except (OSError, NotImplementedError):
                self.skipTest("symlink creation unavailable in this environment")
            rc3, payload3 = self._run_status_refresh(
                self._status_refresh_args(tmp, manifest_path, link_status)
            )
            self.assertEqual(rc3, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertEqual(payload3["result"], rollback.STATUS_REFRESH_RESULT_INVALID)
            self.assertEqual(real_status.read_bytes(), b'{"legacy": "status"}\n')

    def test_status_refresh_repeated_execution_is_idempotent(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            args = self._status_refresh_args(tmp, manifest_path, status_path)
            with manifest_live_environment(entries), \
                 mock.patch.object(
                     rollback, "create_or_verify_retained_tag",
                     side_effect=AssertionError("must not create tags"),
                 ), \
                 mock.patch.object(
                     rollback, "docker_capture",
                     side_effect=AssertionError("must not invoke Docker subprocess"),
                 ), \
                 mock.patch.object(
                     rollback, "compose_command",
                     side_effect=AssertionError("must not invoke compose"),
                 ):
                rc1, payload1 = self._run_status_refresh(args)
                first_status_bytes = status_path.read_bytes()
                first_archives = sorted(p.name for p in (tmp / "evidence").glob("status-*.json")) if (tmp / "evidence").exists() else []
                rc2, payload2 = self._run_status_refresh(args)
                second_status_bytes = status_path.read_bytes()
                second_archives = sorted(p.name for p in (tmp / "evidence").glob("status-*.json")) if (tmp / "evidence").exists() else []
            self.assertEqual(rc1, rollback.EXIT_HEALTHY)
            self.assertFalse(payload1["idempotent_noop"])
            self.assertTrue(payload1["status_persisted"])
            self.assertEqual(payload1["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
            self.assertEqual(rc2, rollback.EXIT_HEALTHY)
            self.assertTrue(payload2["idempotent_noop"])
            self.assertEqual(payload2["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
            self.assertIsNone(payload2["preserved_status"])
            self.assertEqual(first_status_bytes, second_status_bytes)
            self.assertEqual(first_archives, second_archives)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_status_refresh_unresolved_server_metadata_reports_degraded(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            metadata_error = rollback.MetadataUnavailableError(
                "server association unresolved",
                details=[
                    rollback.make_error(
                        rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_unresolved",
                        "server association unresolved",
                    )
                ],
            )
            with manifest_live_environment(entries, config_side_effect=metadata_error):
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_DEGRADED)
            self.assertEqual(payload["status"], rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE)
            self.assertIn("coolify_application_server_unresolved", payload["error_codes"])
            self.assertTrue(payload["manifest_unchanged"])
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            stored = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(stored["status"], rollback.STATUS_DEGRADED_METADATA_UNAVAILABLE)

    def test_status_refresh_cannot_reach_docker_mutation_or_compose_paths(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            with manifest_live_environment(entries), \
                 mock.patch.object(
                     rollback, "create_or_verify_retained_tag",
                     side_effect=AssertionError("tag creation path reached"),
                 ) as create_tag_mock, \
                 mock.patch.object(
                     rollback, "compose_command",
                     side_effect=AssertionError("compose path reached"),
                 ) as compose_mock, \
                 mock.patch.object(
                     rollback, "collect_compose_container_states",
                     side_effect=AssertionError("container state/recreation path reached"),
                 ) as states_mock, \
                 mock.patch.object(
                     rollback, "docker_capture",
                     side_effect=AssertionError("direct Docker subprocess reached"),
                 ) as docker_mock, \
                 mock.patch.object(
                     rollback, "run_image_file",
                     side_effect=AssertionError("image file execution reached"),
                 ) as file_mock, \
                 mock.patch.object(
                     rollback, "run_image_shell",
                     side_effect=AssertionError("image shell execution reached"),
                 ) as shell_mock, \
                 mock.patch.object(
                     rollback, "verify_backend_image",
                     side_effect=AssertionError("backend image verification reached"),
                 ) as backend_mock, \
                 mock.patch.object(
                     rollback, "verify_frontend_image",
                     side_effect=AssertionError("frontend image verification reached"),
                 ) as frontend_mock:
                rc, payload = self._run_status_refresh(
                    self._status_refresh_args(tmp, manifest_path, status_path)
                )
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            self.assertEqual(payload["result"], rollback.STATUS_REFRESH_RESULT_HEALTHY)
            create_tag_mock.assert_not_called()
            compose_mock.assert_not_called()
            states_mock.assert_not_called()
            docker_mock.assert_not_called()
            file_mock.assert_not_called()
            shell_mock.assert_not_called()
            backend_mock.assert_not_called()
            frontend_mock.assert_not_called()
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)


    # --- Gate 3C Stage 2: quiescence state machine & acquisition ---

    def _assert_acquire_evidence_rejected(self, mutate, *, reseal=True, expected_code=None):
        def factory(context, observations):
            evidence = valid_quiescence_evidence(context)
            mutate(evidence, context)
            if reseal:
                return rollback.seal_quiescence_evidence(evidence)
            return evidence

        with tempfile.TemporaryDirectory() as td:
            verifier = FakeQuiescenceVerifier(evidence_factory=factory)
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, verifier=verifier
            )
            with self.assertRaises(rollback.QuiescenceError) as cm:
                manager.acquire(context)
            state = store.load_state()
            self.assertIsNotNone(state)
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertIsNone(manager._active_acquisition_id)
            if expected_code is not None:
                details = getattr(cm.exception, "details", []) or []
                codes = {item.get("code") for item in details if isinstance(item, dict)}
                self.assertIn(expected_code, codes, f"details={details}")
            return cm.exception, state

    def test_quiescence_state_machine_legal_illegal_and_complete_acquisition(self):
        for source, targets in rollback.QUIESCENCE_LEGAL_TRANSITIONS.items():
            for target in targets:
                with self.subTest(legal=f"{source}->{target}"):
                    rollback._validate_quiescence_transition(source, target)
        illegal = [
            ("IDLE", "HELD"),
            ("IDLE", "FAILED"),
            ("ACQUIRING", "HELD"),
            ("ACQUIRING", "RELEASING"),
            ("DRAINING", "HELD"),
            ("DRAINING", "RELEASING"),
            ("VERIFYING", "IDLE"),
            ("HELD", "IDLE"),
            ("HELD", "FAILED"),
            ("RELEASING", "HELD"),
            ("RECOVERY_REQUIRED", "IDLE"),
            ("RECOVERY_REQUIRED", "ACQUIRING"),
            ("FAILED", "HELD"),
            ("FAILED", "ACQUIRING"),
        ]
        for source, target in illegal:
            with self.subTest(illegal=f"{source}->{target}"):
                with self.assertRaises(rollback.QuiescenceTransitionError):
                    rollback._validate_quiescence_transition(source, target)

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            before = rollback._quiescence_now_utc()
            lease = manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertEqual(
                [item["to"] for item in state["transition_history"]],
                [
                    rollback.QUIESCENCE_STATE_ACQUIRING,
                    rollback.QUIESCENCE_STATE_DRAINING,
                    rollback.QUIESCENCE_STATE_VERIFYING,
                    rollback.QUIESCENCE_STATE_HELD,
                ],
            )
            self.assertEqual(lease["acquisition_id"], state["acquisition_id"])
            self.assertRegex(lease["acquisition_id"], rollback.QUIESCENCE_ACQUISITION_ID_RE)
            self.assertEqual(state["evidence_digest"], lease["evidence_digest"])
            self.assertTrue(Path(state["evidence_path"]).is_file())
            self.assertEqual(state["owner"], lease["owner"])
            self.assertEqual(state["host_identity"], QUIESCENCE_HOST_IDENTITY)
            self.assertEqual(
                rollback.quiescence_state_payload_errors(state),
                [],
            )
            self.assertTrue((store.state_path).exists())
            if os.name == "posix":
                self.assertEqual(store.state_path.stat().st_mode & 0o777, 0o600)
            evidence = store.load_evidence(Path(state["evidence_path"]))
            rollback.validate_quiescence_evidence(
                evidence,
                expected_host_identity=QUIESCENCE_HOST_IDENTITY,
                expected_owner=lease["owner"],
                expected_acquisition_id=lease["acquisition_id"],
                expected_context=lease["context"],
                now=rollback._quiescence_now_utc(),
            )
            call_names = [name for name, _ in adapter.calls]
            for required_call in (
                "ensure_available",
                "host_identity",
                "prevent_new_cleanup_admission",
                "verify_control_plane_stopped",
                "verify_host_cleanup_gates",
                "inspect_cleanup_processes",
                "drain_admitted_cleanup",
                "verify_docker_operations_complete",
                "verify_no_unaccounted_cleanup_actors",
            ):
                self.assertIn(required_call, call_names)
            observed = verifier.calls[-1][1]
            for required_observation in (
                "prevent_new_cleanup_admission",
                "verify_control_plane_stopped",
                "verify_host_cleanup_gates",
                "inspect_cleanup_processes",
                "drain_admitted_cleanup",
                "verify_docker_operations_complete",
                "verify_no_unaccounted_cleanup_actors",
            ):
                self.assertIn(required_observation, observed)

    def test_quiescence_acquisition_rejects_missing_running_unexpected_container_and_inventory_conflicts(self):
        def missing_container(evidence, context):
            evidence["coolify_containers"].update(
                {"expected": [], "observed": [], "missing": ["coolify-app-1"]}
            )

        def running_container(evidence, context):
            evidence["coolify_containers"]["observed"][0]["running"] = True

        def restarting_container(evidence, context):
            evidence["coolify_containers"]["observed"][0]["restarting"] = True

        def unexpected_container(evidence, context):
            evidence["coolify_containers"]["unexpected"] = ["extra-container"]

        def conflicting_inventory(evidence, context):
            evidence["coolify_containers"]["observed"].append(
                {
                    **evidence["coolify_containers"]["observed"][0],
                    "id": "extra-container",
                }
            )

        cases = [
            ("missing_coolify_container", missing_container, "container_expected_missing"),
            ("running_container", running_container, "container_running"),
            ("restarting_container", restarting_container, "container_restarting"),
            ("unexpected_container", unexpected_container, "container_unexpected"),
            ("conflicting_inventory", conflicting_inventory, "container_inventory_conflict"),
        ]
        for name, mutate, code in cases:
            with self.subTest(case=name):
                self._assert_acquire_evidence_rejected(mutate, expected_code=code)

    def test_quiescence_acquisition_rejects_missing_host_identity_and_adapter_cases(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            adapter.host_identity_value = {}
            with self.assertRaises(rollback.QuiescenceError):
                manager.acquire(context)
            self.assertFalse(store.state_path.exists())
            self.assertNotIn("prevent_new_cleanup_admission", [n for n, _ in adapter.calls])

        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["host_identity"] = RuntimeError("host identity unavailable")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            with self.assertRaises(rollback.QuiescenceError):
                manager.acquire(context)
            self.assertFalse(store.state_path.exists())

        # Default adapters are absent/unavailable and fail closed before state writes.
        with tempfile.TemporaryDirectory() as td:
            store = rollback.QuiescenceStateStore(Path(td) / "quiescence")
            manager = rollback.QuiescenceManager(store)
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                manager.acquire(make_test_quiescence_context())
            self.assertFalse(store.state_path.exists())

        # Adapter raising unavailable at a later step also fails closed, not HELD.
        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["verify_host_cleanup_gates"] = (
                rollback.QuiescenceAdapterUnavailableError("gate adapter disabled")
            )
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertIsNone(manager._active_acquisition_id)

    def test_quiescence_acquisition_rejects_restart_process_drain_gate_and_unknown_actor_evidence(self):
        def restart_policy(evidence, context):
            evidence["coolify_containers"]["observed"][0]["restart_policy"] = "always"
            evidence["restart_suppression"]["policies"]["coolify-app-1"] = "always"

        def restart_not_suppressed(evidence, context):
            evidence["coolify_containers"]["observed"][0]["restart_suppressed"] = False

        def process_running(evidence, context):
            evidence["cleanup_processes"]["running"] = [{"pid": 123, "cmd": "docker rmi"}]

        def cleanup_unaccounted(evidence, context):
            evidence["cleanup_processes"]["unaccounted"] = ["mystery-process"]

        def drain_not_complete(evidence, context):
            evidence["drain"]["drained"] = False
            evidence["drain"]["pending"] = ["cleanup-2"]
            evidence["drain"]["previously_admitted_cleanup"][0]["drained"] = False

        def drain_timeout(evidence, context):
            evidence["drain"]["timeout_occurred"] = True

        def docker_unverified(evidence, context):
            evidence["docker_operations"]["cleanup_operations_complete"] = False
            evidence["docker_operations"]["in_flight"] = ["image-rm-op"]

        def docker_inventory_bad(evidence, context):
            evidence["docker_operations"]["inventory_hash"] = "not-a-hash"

        def gate_missing(evidence, context):
            evidence["host_gates"]["gates"] = []

        def gate_inactive(evidence, context):
            evidence["host_gates"]["gates"][0]["active"] = False

        def old_schema1_ungated(evidence, context):
            evidence["host_gates"]["old_schema1_rollback_sync"]["gated"] = False
            evidence["host_gates"]["old_schema1_rollback_sync"]["treatment"] = "unknown"

        def unknown_actor(evidence, context):
            evidence["unaccounted_cleanup_actors"] = ["unknown-host-agent"]
            evidence["host_gates"]["unknown_actors"] = ["unknown-cron"]

        cases = [
            ("restart_policy_not_suppressed", restart_policy, "container_restart_policy_invalid"),
            ("restart_not_suppressed", restart_not_suppressed, "container_restart_not_suppressed"),
            ("cleanup_process_running", process_running, "cleanup_process_running"),
            ("cleanup_process_unaccounted", cleanup_unaccounted, "cleanup_process_unaccounted"),
            ("previously_admitted_cleanup_not_drained", drain_not_complete, "drain_not_complete"),
            ("drain_timeout", drain_timeout, "drain_timeout"),
            ("docker_operation_completion_unverified", docker_unverified, "docker_cleanup_not_complete"),
            ("docker_inventory_hash_invalid", docker_inventory_bad, "docker_inventory_hash_invalid"),
            ("host_cron_gate_missing", gate_missing, "host_gate_required_missing"),
            ("host_cron_gate_inactive", gate_inactive, "host_gate_required_missing"),
            ("old_schema1_helper_cron_ungated", old_schema1_ungated, "old_schema1_cron_ungated"),
            ("unknown_cleanup_actor", unknown_actor, "unaccounted_cleanup_actor"),
        ]
        for name, mutate, code in cases:
            with self.subTest(case=name):
                self._assert_acquire_evidence_rejected(mutate, expected_code=code)

    def test_quiescence_acquisition_rejects_stale_conflicting_invalid_digest_and_missing_fields(self):
        def stale_evidence(evidence, context):
            evidence["verified_at"] = "2020-01-01T00:00:00Z"

        def future_evidence(evidence, context):
            evidence["verified_at"] = "2099-01-01T00:00:00Z"

        def conflicting_host(evidence, context):
            evidence["host_identity"]["hostname"] = "other-host"

        def conflicting_owner(evidence, context):
            evidence["owner"]["identity"] = "rollback-helper:other-owner"

        def conflicting_target(evidence, context):
            evidence["target"]["deployment_id"] = 9999

        def missing_drain(evidence, context):
            evidence.pop("drain", None)

        def missing_host(evidence, context):
            evidence.pop("host_identity", None)

        cases = [
            ("stale_evidence", stale_evidence, "evidence_stale"),
            ("future_dated_evidence", future_evidence, "evidence_future_dated"),
            ("conflicting_host", conflicting_host, "host_identity_conflict"),
            ("conflicting_owner", conflicting_owner, "owner_conflict"),
            ("conflicting_target", conflicting_target, "evidence_target_conflict"),
            ("missing_required_evidence_field", missing_host, "evidence_missing_field"),
            ("missing_drain_evidence", missing_drain, "drain_evidence_missing"),
        ]
        for name, mutate, code in cases:
            with self.subTest(case=name):
                self._assert_acquire_evidence_rejected(mutate, expected_code=code)

        # Invalid evidence digest (mutated after sealing, not re-sealed).
        self._assert_acquire_evidence_rejected(
            lambda evidence, context: evidence["drain"].update({"quiet_period_seconds": 31}),
            reseal=False,
            expected_code="evidence_hash_mismatch",
        )

    def test_quiescence_evidence_requires_independent_verifier_and_structured_proofs(self):
        with tempfile.TemporaryDirectory() as td:
            verifier = FakeQuiescenceVerifier(
                evidence_factory=lambda context, observations: {"success": True}
            )
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, verifier=verifier
            )
            with self.assertRaises(rollback.QuiescenceEvidenceError):
                manager.acquire(context)
            state = store.load_state()
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)

        def same_owner_verifier_factory(context, observations):
            evidence = valid_quiescence_evidence(context)
            evidence["verifier"]["identity"] = context["quiescence"]["owner"]["identity"]
            return rollback.seal_quiescence_evidence(evidence)

        with tempfile.TemporaryDirectory() as td:
            verifier = FakeQuiescenceVerifier(evidence_factory=same_owner_verifier_factory)
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, verifier=verifier
            )
            with self.assertRaises(rollback.QuiescenceEvidenceError) as cm:
                manager.acquire(context)
            codes = {item["code"] for item in cm.exception.details}
            self.assertIn("verifier_not_separate", codes)
            self.assertNotEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_HELD)

        base_descriptor_context = attach_synthetic_descriptor(
            make_test_quiescence_context(), acquisition_id="acq-" + "1" * 32
        )
        augmented = augment_quiescence_context(base_descriptor_context)
        errors = rollback.quiescence_evidence_errors(
            {"success": True},
            expected_host_identity=QUIESCENCE_HOST_IDENTITY,
            expected_owner=QUIESCENCE_OWNER,
            expected_acquisition_id=augmented["quiescence"]["acquisition_id"],
            expected_context=base_descriptor_context,
        )
        self.assertTrue(errors)

    def test_quiescence_partial_acquisition_compensation_and_recovery_required(self):
        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["verify_control_plane_stopped"] = RuntimeError("container observation failed")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            with self.assertRaises(rollback.QuiescenceError):
                manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_FAILED)
            self.assertTrue(state["release"]["partial_acquisition_compensated"])
            compensation_calls = [
                payload for name, payload in adapter.calls if name == "compensate_partial_acquisition"
            ]
            self.assertEqual(compensation_calls[0]["failed_state"], rollback.QUIESCENCE_STATE_DRAINING)
            self.assertIsNone(manager._active_acquisition_id)

        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["verify_control_plane_stopped"] = RuntimeError("observation failed")
            adapter.fail["compensate_partial_acquisition"] = RuntimeError("compensation failed")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            with self.assertRaises(rollback.QuiescenceError):
                manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIn("observation failed", state["recovery_reason"])

    def test_quiescence_concurrent_acquisition_rejected_and_no_old_lease_adoption(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            other_manager = rollback.QuiescenceManager(
                store, FakeQuiescenceControlAdapter(), FakeQuiescenceVerifier()
            )
            with self.assertRaises(rollback.QuiescenceLockTimeoutError):
                other_manager.acquire(context)
            with self.assertRaises(rollback.QuiescenceNotHeldError):
                other_manager.verify_held_for_rollback(lease)
            # A fresh process/manager cannot adopt the old lease for release either.
            with self.assertRaises(rollback.QuiescenceError):
                other_manager.release(
                    lease,
                    post_rollback_evidence=rollback.seal_quiescence_evidence({"bad": True}),
                    critical_section_completed=True,
                )
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertEqual(state["acquisition_id"], lease["acquisition_id"])
            # Simulate process death releasing the OS owner lock while HELD persists:
            # a new process must not adopt the old lease; it transitions stale HELD to
            # RECOVERY_REQUIRED and explicit separately authorized recovery is required.
            manager._release_owner_lock_handle()
            new_manager = rollback.QuiescenceManager(
                store, FakeQuiescenceControlAdapter(), FakeQuiescenceVerifier()
            )
            with self.assertRaises(rollback.QuiescenceStateStaleError):
                new_manager.acquire(context)
            recovered_state = read_quiescence_state(store)
            self.assertEqual(
                recovered_state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )
            self.assertIn("stale/abandoned", recovered_state["recovery_reason"])
            recovery = new_manager.explicit_recovery(
                acquisition_id=lease["acquisition_id"],
                confirmation=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                operator_identity="operator:test",
            )
            self.assertEqual(recovery["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(recovery["recovery_result"], "EXPLICIT_RECOVERY_RELEASED")

    def test_quiescence_wrong_owner_release_rejection_and_stale_state_recovery(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            post_ok = manager.verify_post_rollback(
                lease,
                protected_images={
                    svc: {
                        "ref": context["protected_images"][svc]["ref"],
                        "image_id": context["protected_images"][svc]["image_id"],
                        "observed_image_id": context["protected_images"][svc]["image_id"],
                    }
                    for svc in rollback.ROLLBACK_SERVICES
                },
                container_states={
                    svc: {
                        "running": True,
                        "status": "running",
                        "healthy": True,
                        "image_id": context["protected_images"][svc]["image_id"],
                        "config_image": context["protected_images"][svc]["ref"],
                    }
                    for svc in rollback.ROLLBACK_SERVICES
                },
            )
            calls_before_wrong_release = len(adapter.calls)
            wrong_owner_lease = copy.deepcopy(lease)
            wrong_owner_lease["owner"]["identity"] = "rollback-helper:wrong"
            with self.assertRaises(rollback.QuiescenceOwnershipError):
                manager.release(
                    wrong_owner_lease,
                    post_rollback_evidence=post_ok,
                    critical_section_completed=True,
                )
            wrong_acq_lease = copy.deepcopy(lease)
            wrong_acq_lease["acquisition_id"] = "acq-" + "2" * 32
            with self.assertRaises(rollback.QuiescenceOwnershipError):
                manager.release(
                    wrong_acq_lease,
                    post_rollback_evidence=post_ok,
                    critical_section_completed=True,
                )
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertEqual(len(adapter.calls), calls_before_wrong_release)

            # Stale HELD evidence/lease is rejected and becomes RECOVERY_REQUIRED.
            future = rollback._quiescence_now_utc() + __import__("datetime").timedelta(seconds=1000)
            with self.assertRaises(rollback.QuiescenceStateStaleError):
                manager.verify_held_for_rollback(lease, now=future)
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

    def test_quiescence_cli_adapters_default_fail_closed_without_side_effects(self):
        # Exercise the module-level default adapter/verifier getters directly.
        self.assertIsInstance(
            rollback.get_active_quiescence_control_adapter(),
            rollback.UnavailableQuiescenceControlAdapter,
        )
        self.assertIsInstance(
            rollback.get_active_quiescence_verifier(),
            rollback.UnavailableQuiescenceVerifier,
        )
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback.get_active_quiescence_control_adapter().ensure_available()
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback.get_active_quiescence_verifier().ensure_available()


    # --- Gate 3C Stage 2: durability, crash safety & security ---

    def test_quiescence_durable_atomic_archive_preservation_and_collision(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            held_bytes = store.state_path.read_bytes()
            held_sha = hashlib.sha256(held_bytes).hexdigest()
            release_quiescence_cleanly(manager, lease, context)
            archive = store.evidence_dir / f"quiescence-state-{held_sha[:16]}.json"
            self.assertTrue(archive.is_file())
            self.assertEqual(archive.read_bytes(), held_bytes)
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_IDLE)

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            held_bytes = store.state_path.read_bytes()
            held_sha = hashlib.sha256(held_bytes).hexdigest()
            collision = store.evidence_dir / f"quiescence-state-{held_sha[:16]}.json"
            collision.write_bytes(b"conflicting archived state bytes\n")
            with self.assertRaises(rollback.QuiescencePersistenceError):
                release_quiescence_cleanly(manager, lease, context)
            self.assertEqual(collision.read_bytes(), b"conflicting archived state bytes\n")
            self.assertEqual(store.state_path.read_bytes(), held_bytes)
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_HELD)

    def test_quiescence_atomic_persistence_and_permission_failure_preserve_prior_state(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            original = store.state_path.read_bytes()
            real_replace = os.replace

            def fail_state_replace(src, dst):
                if Path(dst) == store.state_path:
                    raise OSError("simulated state replace failure")
                return real_replace(src, dst)

            with mock.patch.object(rollback.os, "replace", side_effect=fail_state_replace):
                with self.assertRaises(rollback.QuiescencePersistenceError):
                    store.save_state(store.load_state())
            self.assertEqual(store.state_path.read_bytes(), original)
            self.assertEqual(list(store.state_dir.glob(".state.json.*")), [])

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            with mock.patch.object(
                rollback.os, "replace", side_effect=PermissionError("permission denied")
            ):
                with self.assertRaises(rollback.QuiescencePersistenceError):
                    manager.acquire(context)
            self.assertFalse(store.state_path.exists())
            self.assertNotIn("prevent_new_cleanup_admission", [n for n, _ in adapter.calls])

    def test_quiescence_lock_timeout_prevents_writes_and_concurrent_acquisition(self):
        with tempfile.TemporaryDirectory() as td:
            store = rollback.QuiescenceStateStore(
                Path(td) / "quiescence", lock_timeout=0.1, poll=0.01
            )
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            manager = rollback.QuiescenceManager(store, adapter, verifier)
            outcome = {}

            def contender():
                try:
                    manager.acquire(make_test_quiescence_context())
                    outcome["status"] = "acquired"
                except Exception as exc:  # noqa: BLE001 - asserted below
                    outcome["status"] = type(exc).__name__

            with store.owner_lock():
                thread = threading.Thread(target=contender)
                thread.start()
                thread.join(timeout=2.0)
                self.assertFalse(thread.is_alive())
            self.assertEqual(outcome.get("status"), "QuiescenceLockTimeoutError")
            self.assertFalse(store.state_path.exists())
            self.assertNotIn("prevent_new_cleanup_admission", [n for n, _ in adapter.calls])

    def test_quiescence_process_interruption_leaves_non_held_recovery_state(self):
        class Interrupted(BaseException):
            pass

        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["verify_host_cleanup_gates"] = Interrupted("simulated kill")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            with self.assertRaises(Interrupted):
                manager.acquire(context)
            state = read_quiescence_state(store)
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_DRAINING)
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertIsNone(manager._active_acquisition_id)
            persisted = read_quiescence_state(store)
            self.assertEqual(
                persisted["state"], rollback.QUIESCENCE_STATE_DRAINING
            )
            other = rollback.QuiescenceManager(
                store, FakeQuiescenceControlAdapter(), FakeQuiescenceVerifier()
            )
            with self.assertRaises(rollback.QuiescenceStateStaleError):
                other.acquire(context)
            recovered = read_quiescence_state(store)
            self.assertEqual(
                recovered["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

    def test_quiescence_corrupt_state_and_corrupt_evidence_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            store = rollback.QuiescenceStateStore(Path(td) / "quiescence")
            store.ensure_directories()
            store.state_path.write_text("{not-json", encoding="utf-8")
            with self.assertRaises(rollback.QuiescenceStateCorruptError):
                store.load_state()
            manager = rollback.QuiescenceManager(
                store, FakeQuiescenceControlAdapter(), FakeQuiescenceVerifier()
            )
            with self.assertRaises(rollback.QuiescenceStateCorruptError):
                manager.acquire(make_test_quiescence_context())
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIn("corrupt", state["recovery_reason"])
            archives = list(store.evidence_dir.glob("quiescence-state-*.json"))
            self.assertTrue(any(path.read_text(encoding="utf-8") == "{not-json" for path in archives))

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            state = store.load_state()
            evidence_path = Path(state["evidence_path"])
            evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
            evidence["drain"]["drained"] = False
            evidence_path.write_text(json.dumps(evidence), encoding="utf-8")
            with self.assertRaises(rollback.QuiescenceEvidenceError):
                manager.verify_held_for_rollback(lease)
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

    def test_quiescence_symlink_and_path_traversal_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            real_dir = tmp / "real"
            real_dir.mkdir()
            link_dir = tmp / "state-link"
            try:
                os.symlink(real_dir, link_dir, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("symlink creation unavailable in this environment")
            store = rollback.QuiescenceStateStore(link_dir)
            with self.assertRaises(rollback.QuiescencePersistenceError):
                store.ensure_directories()

            safe_dir = tmp / "safe"
            store_safe = rollback.QuiescenceStateStore(safe_dir)
            store_safe.ensure_directories()
            target_state = tmp / "target-state.json"
            target_state.write_text("{}", encoding="utf-8")
            os.symlink(target_state, store_safe.state_path)
            with self.assertRaises(rollback.QuiescencePersistenceError):
                store_safe.load_state()

            target_evidence = tmp / "target-evidence.json"
            target_evidence.write_text("{}", encoding="utf-8")
            evidence_link = store_safe.evidence_dir / "evil-evidence.json"
            os.symlink(target_evidence, evidence_link)
            with self.assertRaises(rollback.QuiescenceError):
                rollback.load_quiescence_evidence_file(
                    evidence_link, allowed_dir=store_safe.evidence_dir
                )

            with self.assertRaises(rollback.QuiescencePersistenceError):
                rollback._validate_quiescence_path(
                    tmp / "nested" / ".." / "traversal.json", "test"
                )

    def test_quiescence_idempotent_evidence_store_and_no_silent_lease_renewal(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            state_before = store.state_path.read_bytes()
            state = store.load_state()
            evidence = store.load_evidence(Path(state["evidence_path"]))
            first_info = store.store_evidence(evidence)
            second_info = store.store_evidence(evidence)
            self.assertEqual(first_info["path"], second_info["path"])
            self.assertEqual(first_info["evidence_hash"], second_info["evidence_hash"])
            verified = manager.verify_held_for_rollback(lease)
            self.assertTrue(verified["verified"])
            self.assertEqual(store.state_path.read_bytes(), state_before)
            self.assertEqual(
                store.load_state()["lease_expires_at"], state["lease_expires_at"]
            )
            self.assertEqual(
                store.load_state()["last_verified_at"], state["last_verified_at"]
            )
            release_quiescence_cleanly(manager, lease, context)
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_IDLE)
            idle_bytes = store.state_path.read_bytes()
            with self.assertRaises(rollback.QuiescenceNotHeldError):
                manager.release(
                    lease,
                    post_rollback_evidence=valid_post_rollback_evidence(
                        augment_quiescence_context(
                            lease["context"],
                            owner=lease["owner"],
                            host_identity=lease["host_identity"],
                            acquisition_id=lease["acquisition_id"],
                        )
                    ),
                    critical_section_completed=True,
                )
            self.assertEqual(store.state_path.read_bytes(), idle_bytes)
            with self.assertRaises(rollback.QuiescenceNotHeldError):
                manager.verify_held_for_rollback(lease)

    def test_quiescence_partial_release_failure_crash_and_recovery_required(self):
        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["release_cleanup_gates"] = RuntimeError("gate release failed")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            lease = manager.acquire(context)
            with self.assertRaises(rollback.QuiescenceError):
                release_quiescence_cleanly(manager, lease, context)
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIn("release failed", state["recovery_reason"])
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)

        with tempfile.TemporaryDirectory() as td:
            verifier = FakeQuiescenceVerifier(
                release_factory=lambda context, observations: {"success": True}
            )
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, verifier=verifier
            )
            lease = manager.acquire(context)
            with self.assertRaises(rollback.QuiescenceError):
                release_quiescence_cleanly(manager, lease, context)
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            protected = {
                svc: {
                    "ref": lease["context"]["protected_images"][svc]["ref"],
                    "image_id": lease["context"]["protected_images"][svc]["image_id"],
                    "observed_image_id": lease["context"]["protected_images"][svc]["image_id"],
                }
                for svc in rollback.ROLLBACK_SERVICES
            }
            container_states = {
                svc: {
                    "running": True,
                    "status": "running",
                    "healthy": True,
                    "image_id": lease["context"]["protected_images"][svc]["image_id"],
                    "config_image": lease["context"]["protected_images"][svc]["ref"],
                }
                for svc in rollback.ROLLBACK_SERVICES
            }
            post = manager.verify_post_rollback(
                lease,
                protected_images=protected,
                container_states=container_states,
            )
            real_save = store.save_state

            def fail_idle_save(state_payload):
                if state_payload.get("state") == rollback.QUIESCENCE_STATE_IDLE:
                    raise rollback.QuiescencePersistenceError("simulated crash saving IDLE")
                return real_save(state_payload)

            with mock.patch.object(store, "save_state", side_effect=fail_idle_save):
                with self.assertRaises(rollback.QuiescencePersistenceError):
                    manager.release(
                        lease,
                        post_rollback_evidence=post,
                        critical_section_completed=True,
                    )
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)

        # Release process crash (BaseException) leaves durable RELEASING, not IDLE;
        # explicit operator recovery is required.
        class ReleaseCrash(BaseException):
            pass

        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            adapter.fail["release_cleanup_gates"] = ReleaseCrash("simulated release crash")
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, adapter=adapter
            )
            lease = manager.acquire(context)
            with self.assertRaises(ReleaseCrash):
                release_quiescence_cleanly(manager, lease, context)
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RELEASING)
            self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
            manager._release_owner_lock_handle()  # simulate crashed process lock disappearance
            adapter.fail.pop("release_cleanup_gates", None)
            recovery = manager.explicit_recovery(
                acquisition_id=lease["acquisition_id"],
                confirmation=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                operator_identity="operator:test",
            )
            self.assertEqual(recovery["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(recovery["recovery_result"], "EXPLICIT_RECOVERY_RELEASED")
            with self.assertRaises(rollback.QuiescenceRecoveryError):
                manager.explicit_recovery(
                    acquisition_id=lease["acquisition_id"],
                    confirmation="wrong",
                    operator_identity="operator:test",
                )

    def test_quiescence_release_rejects_missing_or_invalid_post_rollback_evidence(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            with self.assertRaises(rollback.QuiescenceError):
                manager.release(
                    lease,
                    post_rollback_evidence=None,
                    critical_section_completed=True,
                )
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            augmented = augment_quiescence_context(
                lease["context"],
                owner=lease["owner"],
                host_identity=lease["host_identity"],
                acquisition_id=lease["acquisition_id"],
            )
            invalid_image = valid_post_rollback_evidence(augmented)
            invalid_image["protected_images"]["frontend"]["observed_image_id"] = (
                "sha256:" + "0" * 64
            )
            invalid_image = rollback.seal_quiescence_evidence(invalid_image)
            with self.assertRaises(rollback.QuiescenceEvidenceError):
                manager.release(
                    lease,
                    post_rollback_evidence=invalid_image,
                    critical_section_completed=True,
                )
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            augmented = augment_quiescence_context(
                lease["context"],
                owner=lease["owner"],
                host_identity=lease["host_identity"],
                acquisition_id=lease["acquisition_id"],
            )
            invalid_container = valid_post_rollback_evidence(augmented)
            invalid_container["container_verification"]["backend"]["healthy"] = False
            invalid_container = rollback.seal_quiescence_evidence(invalid_container)
            with self.assertRaises(rollback.QuiescenceEvidenceError):
                manager.release(
                    lease,
                    post_rollback_evidence=invalid_container,
                    critical_section_completed=True,
                )
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            augmented = augment_quiescence_context(
                lease["context"],
                owner=lease["owner"],
                host_identity=lease["host_identity"],
                acquisition_id=lease["acquisition_id"],
            )
            valid_post = valid_post_rollback_evidence(augmented)
            with self.assertRaises(rollback.QuiescenceReleaseError):
                manager.release(
                    lease,
                    post_rollback_evidence=valid_post,
                    critical_section_completed=False,
                )
            self.assertEqual(
                store.load_state()["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

    def test_quiescence_security_rejects_injection_and_never_runs_host_commands(self):
        def injection_evidence(context, observations):
            evidence = valid_quiescence_evidence(context)
            evidence["coolify_containers"]["observed"][0]["id"] = "x; touch /tmp/pwned"
            evidence["host_gates"]["gates"][0]["path"] = "/etc/cron.d/x;id"
            evidence["verifier"]["identity"] = "$(id)"
            return rollback.seal_quiescence_evidence(evidence)

        with tempfile.TemporaryDirectory() as td:
            verifier = FakeQuiescenceVerifier(evidence_factory=injection_evidence)
            store, adapter, verifier, manager, context = make_quiescence_test_env(
                td, verifier=verifier
            )
            with mock.patch.object(rollback.subprocess, "run", side_effect=AssertionError("no subprocess")), \
                 mock.patch.object(rollback, "docker_capture", side_effect=AssertionError("no docker")), \
                 mock.patch.object(rollback, "docker_check", side_effect=AssertionError("no docker")), \
                 mock.patch.object(rollback, "run_image_file", side_effect=AssertionError("no image exec")), \
                 mock.patch.object(rollback, "run_image_shell", side_effect=AssertionError("no image exec")):
                with self.assertRaises(rollback.QuiescenceEvidenceError) as cm:
                    manager.acquire(context)
            codes = {item["code"] for item in cm.exception.details}
            self.assertIn("container_id_invalid", codes)
            self.assertIn("host_gate_path_invalid", codes)
            self.assertIn("verifier_field_invalid", codes)
            self.assertNotEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_HELD)

        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            with mock.patch.object(rollback.subprocess, "run", side_effect=AssertionError("no subprocess")), \
                 mock.patch.object(rollback, "docker_capture", side_effect=AssertionError("no docker")), \
                 mock.patch.object(rollback, "docker_check", side_effect=AssertionError("no docker")), \
                 mock.patch.object(rollback, "run_image_file", side_effect=AssertionError("no image exec")), \
                 mock.patch.object(rollback, "run_image_shell", side_effect=AssertionError("no image exec")):
                lease = manager.acquire(context)
                release_quiescence_cleanly(manager, lease, context)
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_IDLE)

        # Context secret-like extra fields are not persisted/leaked into state/evidence.
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            context = copy.deepcopy(context)
            context["password"] = "SECRET_MARKER_SHOULD_NOT_LEAK"
            context["token"] = "TOKEN_MARKER_SHOULD_NOT_LEAK"
            lease = manager.acquire(context)
            release_quiescence_cleanly(manager, lease, context)
            for path in [store.state_path, *store.evidence_dir.glob("*.json")]:
                text = path.read_text(encoding="utf-8")
                self.assertNotIn("SECRET_MARKER_SHOULD_NOT_LEAK", text)
                self.assertNotIn("TOKEN_MARKER_SHOULD_NOT_LEAK", text)


    # --- Gate 3C Stage 2: rollback helper integration ---

    def _restore_cmd_fixture(self, tmp, *, apply=True):
        entries = manifest_entries()
        manifest_path = tmp / "manifest.json"
        manifest_path.write_text(json.dumps(manifest_v2(entries)), encoding="utf-8")
        compose_file = tmp / "compose.yml"
        compose_file.write_text(
            "services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8"
        )
        override_file = tmp / "override.yml"
        configured = "\n".join(
            [
                entries[1]["services"]["frontend"]["retained_ref"],
                entries[1]["services"]["backend"]["retained_ref"],
            ]
        )
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            host_prune_cron=str(tmp / "cron"),
            role="previous",
            deployment_id=None,
            compose_project=PROJECT,
            compose_file=str(compose_file),
            override_file=str(override_file),
            evidence_dir=str(tmp / "evidence"),
            apply=apply,
            wait_seconds=5,
        )
        return args, entries, manifest_path, configured

    def test_restore_destructive_refused_without_quiescence_adapter(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._restore_cmd_fixture(
                tmp, apply=True
            )
            manifest_before = manifest_path.read_bytes()
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(
                     rollback,
                     "require_valid_coolify_config",
                     side_effect=AssertionError("must not read Coolify config without authorization"),
                 ) as config_mock, \
                 mock.patch.object(
                     rollback,
                     "require_valid_capacity",
                     side_effect=AssertionError("must not check capacity without authorization"),
                 ) as capacity_mock, \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     side_effect=AssertionError("must not evaluate images without authorization"),
                 ) as eval_mock, \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     side_effect=AssertionError("must not inspect containers without authorization"),
                 ) as states_mock, \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     side_effect=AssertionError("must not invoke Docker without authorization"),
                 ) as capture, \
                 mock.patch.object(
                     rollback,
                     "revalidate_restore_target",
                     side_effect=AssertionError("must not revalidate without quiescence"),
                 ) as revalidate:
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("quiescence", str(cm.exception).lower())
            for mocked in (config_mock, capacity_mock, eval_mock, states_mock, capture, revalidate):
                mocked.assert_not_called()
            self.assertFalse((tmp / "quiescence" / "state.json").exists())
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_before)

    def test_restore_destructive_refused_stale_guard_and_corrupt_state(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._restore_cmd_fixture(
                tmp, apply=True
            )
            with mock.patch.object(
                rollback, "get_active_quiescence_control_adapter",
                return_value=FakeQuiescenceControlAdapter(),
            ), mock.patch.object(
                rollback, "get_active_quiescence_verifier",
                return_value=FakeQuiescenceVerifier(),
            ), mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     return_value={"frontend": [], "backend": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "revalidate_restore_target",
                     return_value=entries[1],
                 ), \
                 mock.patch.object(
                     rollback.QuiescenceManager,
                     "verify_held_for_rollback",
                     side_effect=rollback.QuiescenceStateStaleError("simulated stale HELD state"),
                 ), \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     return_value=subprocess.CompletedProcess([], 0, configured + "\n", ""),
                 ) as capture:
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("stale", str(cm.exception).lower())
            # Phase 1 revalidates HELD immediately after acquiring the helper lock,
            # before any config/image read, Compose modification, or Docker call.
            self.assertEqual(len(capture.call_args_list), 0)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(
                state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            state_dir = tmp / "quiescence"
            state_dir.mkdir(parents=True)
            (state_dir / "state.json").write_text("{corrupt", encoding="utf-8")
            args, entries, manifest_path, configured = self._restore_cmd_fixture(
                tmp, apply=True
            )
            manifest_before = manifest_path.read_bytes()
            with mock.patch.object(
                rollback, "get_active_quiescence_control_adapter",
                return_value=FakeQuiescenceControlAdapter(),
            ), mock.patch.object(
                rollback, "get_active_quiescence_verifier",
                return_value=FakeQuiescenceVerifier(),
            ), mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     return_value={"frontend": [], "backend": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "revalidate_restore_target",
                     side_effect=AssertionError("must not revalidate with corrupt state"),
                 ) as revalidate, \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     return_value=subprocess.CompletedProcess([], 0, configured + "\n", ""),
                 ) as capture:
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("corrupt", str(cm.exception).lower())
            revalidate.assert_not_called()
            self.assertEqual(len(capture.call_args_list), 0)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            state = rollback.QuiescenceStateStore(state_dir).load_state()
            self.assertEqual(
                state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )

    def test_restore_destructive_rejects_wrong_acquisition_lease(self):
        with tempfile.TemporaryDirectory() as td:
            store, adapter, verifier, manager, context = make_quiescence_test_env(td)
            lease = manager.acquire(context)
            wrong = copy.deepcopy(lease)
            wrong["acquisition_id"] = "acq-" + "9" * 32
            with self.assertRaises(rollback.QuiescenceOwnershipError):
                manager.verify_held_for_rollback(wrong)
            self.assertEqual(store.load_state()["state"], rollback.QUIESCENCE_STATE_HELD)
            self.assertEqual(store.load_state()["acquisition_id"], lease["acquisition_id"])

    def test_restore_destructive_allowed_only_with_verified_held_and_releases_idle(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._restore_cmd_fixture(
                tmp, apply=True
            )
            target_entry = entries[1]
            target_states = {
                "frontend": [
                    {
                        "container_id": "frontend-cid",
                        "status": "running",
                        "health": "healthy",
                        "image_id": target_entry["services"]["frontend"]["image_id"],
                        "config_image": target_entry["services"]["frontend"]["retained_ref"],
                    }
                ],
                "backend": [
                    {
                        "container_id": "backend-cid",
                        "status": "running",
                        "health": "healthy",
                        "image_id": target_entry["services"]["backend"]["image_id"],
                        "config_image": target_entry["services"]["backend"]["retained_ref"],
                    }
                ],
            }
            capture_calls = []

            def fake_capture(command, **kwargs):
                capture_calls.append(list(command))
                if "config" in command:
                    return subprocess.CompletedProcess(command, 0, configured + "\n", "")
                if "up" in command:
                    return subprocess.CompletedProcess(command, 0, "compose-up-ok\n", "")
                raise AssertionError(command)

            states_calls = []

            def fake_states(compose_project):
                states_calls.append(compose_project)
                if len(states_calls) == 1:
                    return {"frontend": [], "backend": []}
                return copy.deepcopy(target_states)

            def fake_docker_check(command, what, **kwargs):
                if command[:2] == ["exec", "backend-cid"] and command[-1] == "/app/git-commit.txt":
                    return subprocess.CompletedProcess(command, 0, target_entry["commit"] + "\n", "")
                raise AssertionError(command)

            fake_adapter = FakeQuiescenceControlAdapter()
            fake_verifier = FakeQuiescenceVerifier()
            with mock.patch.object(
                rollback, "get_active_quiescence_control_adapter",
                return_value=fake_adapter,
            ), mock.patch.object(
                rollback, "get_active_quiescence_verifier",
                return_value=fake_verifier,
            ), mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "revalidate_restore_target",
                     return_value=target_entry,
                 ), \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     side_effect=fake_states,
                 ), \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     side_effect=fake_capture,
                 ), \
                 mock.patch.object(
                     rollback,
                     "docker_check",
                     side_effect=fake_docker_check,
                 ), \
                 mock.patch.object(
                     rollback,
                     "run_backend_node_health",
                     return_value={
                         "live": {"status": 200, "body": '{"status":"ok"}'},
                         "version": {"status": 404, "body": ""},
                     },
                 ), \
                 mock.patch.object(
                     rollback,
                     "run_frontend_http_check",
                     return_value={"http_status": 200, "index_html_sha256": INDEX_HASH},
                 ), \
                 mock.patch.object(
                     rollback,
                     "inspect_image",
                     side_effect=make_inspect_image(),
                 ), \
                 contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_restore(args)
            self.assertEqual(rc, 0)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(state["release"]["result"], "RELEASED")
            self.assertRegex(state["release"]["acquisition_id"], rollback.QUIESCENCE_ACQUISITION_ID_RE)
            history_targets = [item["to"] for item in state["transition_history"]]
            self.assertIn(rollback.QUIESCENCE_STATE_HELD, history_targets)
            self.assertEqual(history_targets[-1], rollback.QUIESCENCE_STATE_IDLE)
            ev = json.loads((tmp / "evidence" / "last-restore.json").read_text(encoding="utf-8"))
            self.assertEqual(ev["result"], "PASS")
            self.assertTrue(ev["quiescence"]["verified_before_critical_section"])
            self.assertTrue(ev["quiescence"]["critical_section_completed"])
            self.assertEqual(ev["quiescence"]["release"]["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertTrue(any("up" in call for call in capture_calls))
            self.assertIn(
                "release_cleanup_gates", [name for name, _ in fake_adapter.calls]
            )
            verifier_call_names = [name for name, _ in fake_verifier.calls]
            self.assertIn("verify_quiescence", verifier_call_names)
            self.assertIn("verify_post_rollback", verifier_call_names)
            self.assertIn("verify_release_complete", verifier_call_names)

    def test_restore_dry_run_and_status_commands_available_without_quiescence(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._restore_cmd_fixture(
                tmp, apply=False
            )
            manifest_before = manifest_path.read_bytes()
            with mock.patch.object(
                rollback, "get_active_quiescence_control_adapter",
                side_effect=AssertionError("dry-run must not touch quiescence adapter"),
            ), mock.patch.object(
                rollback, "get_active_quiescence_verifier",
                side_effect=AssertionError("dry-run must not touch quiescence verifier"),
            ), mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "collect_compose_container_states",
                     return_value={"frontend": [], "backend": []},
                 ), \
                 mock.patch.object(
                     rollback,
                     "docker_capture",
                     return_value=subprocess.CompletedProcess([], 0, configured + "\n", ""),
                 ), \
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(rollback.cmd_restore(args), 0)
            self.assertFalse((tmp / "quiescence").exists())
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_before)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            status_args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(tmp / "manifest.json"),
                status=str(tmp / "status.json"),
                host_prune_cron=str(tmp / "cron"),
                check=False,
            )
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=AssertionError("status must not acquire quiescence"),
            ), mock.patch.object(
                rollback.QuiescenceManager,
                "release",
                side_effect=AssertionError("status must not release quiescence"),
            ), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    rollback.cmd_status(status_args), rollback.EXIT_DEGRADED_PERSISTED
                )

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            status_path = tmp / "status.json"
            status_args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(status_path),
                host_prune_cron=str(tmp / "cron"),
            )
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=AssertionError("status-refresh must not acquire quiescence"),
            ), mock.patch.object(
                rollback.QuiescenceManager,
                "release",
                side_effect=AssertionError("status-refresh must not release quiescence"),
            ), mock.patch.object(
                rollback.QuiescenceStateStore,
                "store_evidence",
                side_effect=AssertionError("status-refresh must not store quiescence evidence"),
            ), manifest_live_environment(entries), contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.cmd_status_refresh(status_args)
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            self.assertTrue(status_path.exists())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertFalse((tmp / "quiescence").exists())



class Phase0LegacyRestrictionTests(unittest.TestCase):
    """Gate 3E Phase 0 default fail-closed restrictions (unpatched guard)."""

    def _fixture(self, tmp: Path, *, manifest_data=None):
        entries = manifest_entries()
        manifest_path = tmp / "manifest.json"
        manifest_data = manifest_data if manifest_data is not None else manifest_v2(entries)
        manifest_path.write_text(json.dumps(manifest_data, indent=2, sort_keys=True), encoding="utf-8")
        compose_file = tmp / "compose.yml"
        compose_file.write_text("services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8")
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            status=str(tmp / "status.json"),
            host_prune_cron=str(tmp / "cron"),
            role="previous",
            deployment_id=None,
            compose_project=PROJECT,
            compose_file=str(compose_file),
            override_file=str(tmp / "override.yml"),
            evidence_dir=str(tmp / "evidence"),
            apply=True,
            wait_seconds=5,
        )
        return args, entries, manifest_path, compose_file

    @contextlib.contextmanager
    def _refusal_mocks(self):
        names = (
            "require_valid_coolify_config",
            "require_valid_capacity",
            "evaluate_manifest_entry",
            "collect_compose_container_states",
            "docker_capture",
            "docker_check",
            "compose_command",
            "revalidate_restore_target",
            "write_text_atomic_safe",
            "inspect_image",
            "run_image_file",
            "run_image_shell",
            "create_or_verify_retained_tag",
            "psql_query",
            "list_repository_tags",
            "list_running_project_containers",
            "preserve_manifest_snapshot",
            "write_json_atomic",
            "helper_lock",
        )
        mocks = {}
        with contextlib.ExitStack() as stack:
            for name in names:
                mocks[name] = stack.enter_context(
                    mock.patch.object(
                        rollback,
                        name,
                        side_effect=AssertionError(f"side-effect {name} called on refusal"),
                    )
                )
            yield mocks

    def _assert_restore_refused_cleanly(
        self,
        tmp: Path,
        *,
        expected_exc,
        patch_getters=None,
        state_bytes_before=None,
        assert_quiescence_absent=True,
    ):
        args, _entries, manifest_path, _compose_file = self._fixture(tmp)
        manifest_before = manifest_path.read_bytes()
        compose_before = _compose_file.read_bytes()
        override_path = tmp / "override.yml"
        evidence_dir = tmp / "evidence"
        if state_bytes_before is not None:
            self.assertFalse((override_path).exists())
            self.assertFalse(evidence_dir.exists())
        with self._refusal_mocks() as mocks:
            with contextlib.ExitStack() as stack:
                if patch_getters:
                    for attr, val in patch_getters.items():
                        stack.enter_context(mock.patch.object(rollback, attr, return_value=val))
                with self.assertRaises(expected_exc) as cm:
                    rollback.cmd_restore(args)
            for name, mocked in mocks.items():
                mocked.assert_not_called()
        self.assertEqual(manifest_path.read_bytes(), manifest_before)
        self.assertEqual(_compose_file.read_bytes(), compose_before)
        self.assertFalse(override_path.exists())
        self.assertFalse(evidence_dir.exists())
        self.assertFalse((tmp / ".courtzon-rollback.lock").exists())
        if assert_quiescence_absent:
            self.assertFalse((tmp / "quiescence").exists())
        if state_bytes_before is not None:
            self.assertEqual((tmp / "quiescence" / "state.json").read_bytes(), state_bytes_before)
        return cm.exception

    def test_restore_apply_without_authorization_fails_closed_before_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            exc = self._assert_restore_refused_cleanly(
                Path(td), expected_exc=rollback.QuiescenceAdapterUnavailableError
            )
            self.assertIn("quiescence", str(exc).lower())

    def test_destructive_command_missing_held_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=rollback.QuiescenceNotHeldError("quiescence HELD state missing"),
            ):
                self._assert_restore_refused_cleanly(
                    Path(td), expected_exc=rollback.QuiescenceNotHeldError
                )

    def test_destructive_command_invalid_held_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            manager.acquire(context)  # pre-existing HELD state from another/abandoned owner
            # Simulate process death releasing the OS owner lock while durable HELD remains.
            manager._release_owner_lock_handle()
            state_before = (tmp / "quiescence" / "state.json").read_bytes()
            args, _entries, manifest_path, _compose_file = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            with self._refusal_mocks() as mocks:
                with mock.patch.object(
                    rollback, "get_active_quiescence_control_adapter", return_value=adapter
                ), mock.patch.object(
                    rollback, "get_active_quiescence_verifier", return_value=verifier
                ):
                    with self.assertRaises(rollback.QuiescenceStateStaleError):
                        rollback.cmd_restore(args)
                for mocked in mocks.values():
                    mocked.assert_not_called()
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = json.loads((tmp / "quiescence" / "state.json").read_text(encoding="utf-8"))
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))
            self.assertNotEqual((tmp / "quiescence" / "state.json").read_bytes(), state_before)

    def test_destructive_command_stale_evidence_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=rollback.QuiescenceStateStaleError("stale quiescence evidence"),
            ):
                self._assert_restore_refused_cleanly(
                    Path(td), expected_exc=rollback.QuiescenceStateStaleError
                )

    def test_destructive_command_wrong_host_identity_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            adapter.fail["host_identity"] = rollback.QuiescenceOwnershipError(
                "host identity mismatch"
            )
            self._assert_restore_refused_cleanly(
                Path(td),
                expected_exc=rollback.QuiescenceOwnershipError,
                patch_getters={
                    "get_active_quiescence_control_adapter": adapter,
                    "get_active_quiescence_verifier": verifier,
                },
            )

    def test_destructive_command_wrong_acquisition_owner_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=rollback.QuiescenceOwnershipError("wrong acquisition owner"),
            ):
                self._assert_restore_refused_cleanly(
                    Path(td), expected_exc=rollback.QuiescenceOwnershipError
                )

    def test_destructive_command_lock_contention_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(
                rollback.QuiescenceManager,
                "acquire",
                side_effect=rollback.QuiescenceLockTimeoutError("quiescence owner lock busy"),
            ):
                self._assert_restore_refused_cleanly(
                    Path(td), expected_exc=rollback.QuiescenceLockTimeoutError
                )

    def test_destructive_command_missing_quiescence_adapter_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            self._assert_restore_refused_cleanly(
                Path(td),
                expected_exc=rollback.QuiescenceAdapterUnavailableError,
                patch_getters={
                    "get_active_quiescence_control_adapter": rollback.UnavailableQuiescenceControlAdapter(),
                    "get_active_quiescence_verifier": FakeQuiescenceVerifier(),
                },
            )

    def test_destructive_command_adapter_unavailable_fails_closed(self):
        class _UnavailableAdapter(rollback.QuiescenceControlAdapter):
            def ensure_available(self):
                raise rollback.QuiescenceAdapterUnavailableError("adapter unavailable")

        with tempfile.TemporaryDirectory() as td:
            self._assert_restore_refused_cleanly(
                Path(td),
                expected_exc=rollback.QuiescenceAdapterUnavailableError,
                patch_getters={
                    "get_active_quiescence_control_adapter": _UnavailableAdapter(),
                    "get_active_quiescence_verifier": FakeQuiescenceVerifier(),
                },
            )

    def test_destructive_command_malformed_authorization_data_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            state_dir = tmp / "quiescence"
            state_dir.mkdir(parents=True)
            (state_dir / "state.json").write_text(
                json.dumps({"schema_version": 1, "state": "HELD"}), encoding="utf-8"
            )
            self._assert_restore_refused_cleanly(
                tmp,
                expected_exc=rollback.QuiescenceStateCorruptError,
                patch_getters={
                    "get_active_quiescence_control_adapter": FakeQuiescenceControlAdapter(),
                    "get_active_quiescence_verifier": FakeQuiescenceVerifier(),
                },
                assert_quiescence_absent=False,
            )
            state = json.loads((state_dir / "state.json").read_text(encoding="utf-8"))
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))

    def test_no_automatic_quiescence_release_on_refusal(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            lease = manager.acquire(context)
            release_quiescence_cleanly(manager, lease, context, verifier=verifier)
            state_before = (tmp / "quiescence" / "state.json").read_bytes()
            self._assert_restore_refused_cleanly(
                tmp,
                expected_exc=rollback.QuiescenceAdapterUnavailableError,
                state_bytes_before=state_before,
                assert_quiescence_absent=False,
            )

    def test_no_automatic_emergency_bypass_or_cli_force_flag(self):
        parser = rollback.build_parser()
        for argv in (
            ["restore", "--apply", "--force"],
            ["restore", "--apply", "--skip-quiescence"],
            ["restore", "--apply", "--emergency"],
            ["restore", "--apply", "--confirm-quiescence"],
            ["sync", "--force"],
            ["render-restore", "--skip-quiescence"],
        ):
            with self.subTest(argv=argv):
                with self.assertRaises(SystemExit) as cm:
                    parser.parse_args(argv)
                self.assertEqual(cm.exception.code, 2)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _compose = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            with mock.patch.dict(
                "os.environ",
                {
                    "COURTZON_ROLLBACK_FORCE": "1",
                    "COURTZON_SKIP_QUIESCENCE": "1",
                    "PHASE0_BYPASS": "1",
                },
                clear=False,
            ), contextlib.redirect_stderr(io.StringIO()) as err, contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.main(
                    [
                        "--project",
                        args.project,
                        "--state-dir",
                        str(tmp),
                        "--manifest",
                        str(manifest_path),
                        "restore",
                        "--compose-file",
                        str(_compose),
                        "--compose-project",
                        PROJECT,
                        "--override-file",
                        str(tmp / "override.yml"),
                        "--evidence-dir",
                        str(tmp / "evidence"),
                        "--apply",
                    ]
                )
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertIn("quiescence", err.getvalue().lower())
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "quiescence").exists())

    def test_manifest_v1_and_v2_read_only_inspection_remain_usable(self):
        for label, builder in (("v1", manifest_v1), ("v2", manifest_v2)):
            with self.subTest(schema=label), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                entries = manifest_entries()
                manifest_bytes = (json.dumps(builder(entries), indent=2, sort_keys=True) + "\n").encode("utf-8")
                manifest_path = tmp / "manifest.json"
                manifest_path.write_bytes(manifest_bytes)
                loaded = rollback.load_manifest(manifest_path, expected_project=PROJECT)
                self.assertEqual(len(loaded["deployments"]), 3)
                args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    manifest=str(manifest_path),
                    status=None,
                    host_prune_cron=str(tmp / "cron"),
                    role="previous",
                    deployment_id=None,
                )
                with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                     mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                     mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                     mock.patch.object(
                         rollback,
                         "evaluate_manifest_entry",
                         return_value={"verified": True, "errors": [], "error_items": []},
                     ), \
                     mock.patch.object(rollback, "write_text_atomic_safe", side_effect=AssertionError("write attempted")), \
                     mock.patch.object(rollback, "write_json_atomic", side_effect=AssertionError("write attempted")), \
                     mock.patch.object(rollback, "docker_capture", side_effect=AssertionError("docker mutation attempted")), \
                     mock.patch.object(rollback.QuiescenceManager, "acquire", side_effect=AssertionError("quiescence touched")), \
                     mock.patch.object(rollback.QuiescenceManager, "release", side_effect=AssertionError("quiescence touched")), \
                     contextlib.redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(rollback.cmd_select(args), 0)
                payload = json.loads(out.getvalue())
                self.assertEqual(payload["role"], "previous")
                self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
                self.assertFalse((tmp / "quiescence").exists())
                self.assertFalse((tmp / "status.json").exists())
                self.assertFalse((tmp / "evidence").exists())

    def test_read_only_status_remains_usable_without_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(tmp / "status.json"),
                host_prune_cron=str(tmp / "cron"),
                check=False,
            )
            with mock.patch.object(rollback.QuiescenceManager, "acquire", side_effect=AssertionError("quiescence touched")), \
                 mock.patch.object(rollback.QuiescenceManager, "release", side_effect=AssertionError("quiescence touched")), \
                 mock.patch.object(rollback, "write_json_atomic", side_effect=AssertionError("write attempted")), \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                rc = rollback.cmd_status(args)
            self.assertEqual(rc, rollback.EXIT_DEGRADED_PERSISTED)
            payload = json.loads(out.getvalue())
            self.assertIn("status", payload)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertFalse((tmp / "status.json").exists())
            self.assertFalse((tmp / "quiescence").exists())

    def test_restore_dry_run_is_read_only_and_needs_no_quiescence(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _compose = self._fixture(tmp)
            args.apply = False
            manifest_before = manifest_path.read_bytes()
            with mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}), \
                 mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)), \
                 mock.patch.object(rollback, "require_valid_capacity", return_value={}), \
                 mock.patch.object(
                     rollback,
                     "evaluate_manifest_entry",
                     return_value={"verified": True, "errors": [], "error_items": []},
                 ), \
                 mock.patch.object(rollback, "write_text_atomic_safe", side_effect=AssertionError("write attempted")), \
                 mock.patch.object(rollback, "write_json_atomic", side_effect=AssertionError("write attempted")), \
                 mock.patch.object(rollback, "docker_capture", side_effect=AssertionError("docker command attempted")), \
                 mock.patch.object(rollback, "collect_compose_container_states", side_effect=AssertionError("container inspect attempted")), \
                 mock.patch.object(rollback.QuiescenceManager, "acquire", side_effect=AssertionError("quiescence touched")), \
                 mock.patch.object(rollback.QuiescenceManager, "release", side_effect=AssertionError("quiescence touched")), \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(rollback.cmd_restore(args), 0)
            payload = json.loads(out.getvalue())
            self.assertFalse(payload["apply"])
            self.assertEqual(payload["compose_config_validation"], "not_run_phase0_read_only_dry_run")
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            self.assertFalse((tmp / "quiescence").exists())

    def test_all_other_destructive_paths_guarded_before_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_bytes = json.dumps(manifest_v1(entries)).encode("utf-8")
            manifest_path = tmp / "manifest.json"
            manifest_path.write_bytes(manifest_bytes)
            compose_sentinel = tmp / "compose.yml"
            compose_sentinel.write_text("services: {}\n", encoding="utf-8")
            compose_before = compose_sentinel.read_bytes()
            sync_args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(tmp / "status.json"),
                host_prune_cron=str(tmp / "cron"),
                quiet=True,
            )
            render_args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=None,
                host_prune_cron=str(tmp / "cron"),
                role="previous",
                deployment_id=None,
                output=str(tmp / "rendered.yml"),
            )
            with self._refusal_mocks() as mocks:
                with self.assertRaises(rollback.LegacyPhase0RestrictionError):
                    rollback.cmd_sync(sync_args)
                with self.assertRaises(rollback.LegacyPhase0RestrictionError):
                    rollback.cmd_render_restore(render_args)
                for mocked in mocks.values():
                    mocked.assert_not_called()
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertEqual(compose_sentinel.read_bytes(), compose_before)
            self.assertFalse((tmp / "status.json").exists())
            self.assertFalse((tmp / "rendered.yml").exists())
            self.assertFalse((tmp / ".courtzon-rollback.lock").exists())
            self.assertFalse((tmp / "quiescence").exists())
            with contextlib.redirect_stderr(io.StringIO()) as err, contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    rollback.main(
                        ["--state-dir", str(tmp), "--manifest", str(manifest_path), "sync", "--quiet"]
                    ),
                    rollback.EXIT_INVALID_OR_UNEXPECTED,
                )
                self.assertEqual(
                    rollback.main(
                        [
                            "--state-dir",
                            str(tmp),
                            "--manifest",
                            str(manifest_path),
                            "render-restore",
                            "--output",
                            str(tmp / "rendered.yml"),
                        ]
                    ),
                    rollback.EXIT_INVALID_OR_UNEXPECTED,
                )
            self.assertIn("legacy destructive command", err.getvalue())
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertFalse((tmp / "rendered.yml").exists())


class Phase1QuiescenceAwareIntegrationTests(unittest.TestCase):
    """Gate 3E Phase 1 repository-only quiescence-aware integration tests."""

    def _fixture(
        self,
        tmp: Path,
        *,
        manifest_builder=manifest_v1,
        apply: bool = True,
        wait_seconds: int = 0,
    ):
        entries = manifest_entries()
        manifest_path = tmp / "manifest.json"
        manifest_path.write_text(
            json.dumps(manifest_builder(entries), indent=2, sort_keys=True),
            encoding="utf-8",
        )
        compose_file = tmp / "compose.yml"
        compose_file.write_text(
            "services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8"
        )
        configured = "\n".join(
            [
                entries[1]["services"]["frontend"]["retained_ref"],
                entries[1]["services"]["backend"]["retained_ref"],
            ]
        )
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            host_prune_cron=str(tmp / "cron"),
            role="previous",
            deployment_id=None,
            compose_project=PROJECT,
            compose_file=str(compose_file),
            override_file=str(tmp / "override.yml"),
            evidence_dir=str(tmp / "evidence"),
            apply=apply,
            wait_seconds=wait_seconds,
        )
        return args, entries, manifest_path, configured

    def _healthy_target_states(self, entry):
        return {
            "frontend": [
                {
                    "container_id": "frontend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": entry["services"]["frontend"]["image_id"],
                    "config_image": entry["services"]["frontend"]["retained_ref"],
                }
            ],
            "backend": [
                {
                    "container_id": "backend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": entry["services"]["backend"]["image_id"],
                    "config_image": entry["services"]["backend"]["retained_ref"],
                }
            ],
        }

    @contextlib.contextmanager
    def _refusal_mocks(self, *, allow_helper_lock: bool = False):
        names = (
            "require_valid_coolify_config",
            "require_valid_capacity",
            "evaluate_manifest_entry",
            "collect_compose_container_states",
            "docker_capture",
            "docker_check",
            "compose_command",
            "revalidate_restore_target",
            "write_text_atomic_safe",
            "write_json_atomic",
            "inspect_image",
            "run_image_file",
            "run_image_shell",
            "create_or_verify_retained_tag",
            "psql_query",
            "list_repository_tags",
            "list_running_project_containers",
            "preserve_manifest_snapshot",
        )
        if not allow_helper_lock:
            names = names + ("helper_lock",)
        mocks = {}
        with contextlib.ExitStack() as stack:
            for name in names:
                mocks[name] = stack.enter_context(
                    mock.patch.object(
                        rollback,
                        name,
                        side_effect=AssertionError(f"side-effect {name} called on refusal"),
                    )
                )
            if allow_helper_lock:
                stack.enter_context(
                    mock.patch.object(
                        rollback,
                        "helper_lock",
                        side_effect=lambda *a, **k: contextlib.nullcontext(),
                    )
                )
            yield mocks

    def _patch_adapters(self, stack, *, adapter=None, verifier=None):
        adapter = adapter if adapter is not None else FakeQuiescenceControlAdapter()
        verifier = verifier if verifier is not None else FakeQuiescenceVerifier()
        stack.enter_context(
            mock.patch.object(
                rollback,
                "get_active_quiescence_control_adapter",
                return_value=adapter,
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "get_active_quiescence_verifier",
                return_value=verifier,
            )
        )
        return adapter, verifier

    def _install_runtime(
        self,
        stack,
        entries,
        configured,
        *,
        states_after=None,
        config_rc=0,
        up_rc=0,
        inspect_image_fn=None,
        revalidate_fn=None,
        docker_check_fn=None,
        write_json_atomic_side_effect=None,
        write_text_atomic_side_effect=None,
        backend_health=None,
        frontend_health=None,
    ):
        target_entry = entries[1]
        target_states = self._healthy_target_states(target_entry)
        if states_after is None:
            states_after = target_states
        capture_calls = []
        states_calls = []

        def fake_capture(command, **kwargs):
            capture_calls.append(list(command))
            if "config" in command:
                if config_rc != 0:
                    return subprocess.CompletedProcess(
                        command, config_rc, "", "compose config failed"
                    )
                return subprocess.CompletedProcess(command, 0, configured + "\n", "")
            if "up" in command:
                if up_rc != 0:
                    return subprocess.CompletedProcess(command, up_rc, "", "compose up failed")
                return subprocess.CompletedProcess(command, 0, "compose-up-ok\n", "")
            raise AssertionError(command)

        def fake_states(compose_project):
            states_calls.append(compose_project)
            if len(states_calls) == 1:
                return {"frontend": [], "backend": []}
            return copy.deepcopy(states_after)

        def default_docker_check(command, what, **kwargs):
            if command[:2] == ["exec", "backend-cid"] and command[-1] == "/app/git-commit.txt":
                return subprocess.CompletedProcess(
                    command, 0, target_entry["commit"] + "\n", ""
                )
            raise AssertionError(command)

        stack.enter_context(
            mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True})
        )
        stack.enter_context(
            mock.patch.object(
                rollback, "require_valid_coolify_config", return_value=valid_config(5)
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "require_valid_capacity", return_value={})
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "evaluate_manifest_entry",
                return_value={"verified": True, "errors": [], "error_items": []},
            )
        )
        if revalidate_fn is not None:
            stack.enter_context(
                mock.patch.object(
                    rollback, "revalidate_restore_target", side_effect=revalidate_fn
                )
            )
        else:
            stack.enter_context(
                mock.patch.object(
                    rollback,
                    "revalidate_restore_target",
                    return_value=target_entry,
                )
            )
        stack.enter_context(
            mock.patch.object(
                rollback, "collect_compose_container_states", side_effect=fake_states
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "docker_capture", side_effect=fake_capture)
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "docker_check",
                side_effect=docker_check_fn or default_docker_check,
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_backend_node_health",
                return_value=backend_health
                if backend_health is not None
                else {
                    "live": {"status": 200, "body": '{"status":"ok"}'},
                    "version": {"status": 404, "body": ""},
                },
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_frontend_http_check",
                return_value=frontend_health
                if frontend_health is not None
                else {"http_status": 200, "index_html_sha256": INDEX_HASH},
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "inspect_image",
                side_effect=inspect_image_fn or make_inspect_image(),
            )
        )
        if write_json_atomic_side_effect is not None:
            stack.enter_context(
                mock.patch.object(
                    rollback,
                    "write_json_atomic",
                    side_effect=write_json_atomic_side_effect,
                )
            )
        if write_text_atomic_side_effect is not None:
            stack.enter_context(
                mock.patch.object(
                    rollback,
                    "write_text_atomic_safe",
                    side_effect=write_text_atomic_side_effect,
                )
            )
        return {
            "target_entry": target_entry,
            "target_states": target_states,
            "capture_calls": capture_calls,
            "states_calls": states_calls,
        }

    def _recover_args(self, tmp: Path, acquisition_id: str):
        return SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            acquisition_id=acquisition_id,
            confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
        )

    def _make_recovery_required(self, tmp: Path, *, reason="phase1-test-failure"):
        store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
        lease = manager.acquire(context)
        acquisition_id = lease["acquisition_id"]
        manager.mark_recovery_required(lease, reason)
        return store, adapter, verifier, acquisition_id, context

    # ------------------------------------------------------------------
    # Loader / adapter trust boundary
    # ------------------------------------------------------------------

    def test_phase1_default_loader_unavailable_and_ignores_environment(self):
        with mock.patch.object(rollback.os.path, "lexists", return_value=False), mock.patch.dict(
            "os.environ",
            {
                "COURTZON_QUIESCENCE_ADAPTER": "/tmp/fake-adapter.py",
                "COURTZON_QUIESCENCE_ADAPTER_PATH": "/tmp/fake-adapter.py",
                "COURTZON_ROLLBACK_QUIESCENCE_ADAPTER": "/tmp/fake-adapter.py",
            },
            clear=False,
        ):
            self.assertIsInstance(
                rollback.get_active_quiescence_control_adapter(),
                rollback.UnavailableQuiescenceControlAdapter,
            )
            self.assertIsInstance(
                rollback.get_active_quiescence_verifier(),
                rollback.UnavailableQuiescenceVerifier,
            )
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                rollback.get_active_quiescence_control_adapter().ensure_available()
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                rollback.get_active_quiescence_verifier().ensure_available()

    def test_phase1_loader_rejects_incomplete_artifact_pair(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            adapter = tmp / "adapter.py"
            library = tmp / "library.py"
            for adapter_present, library_present in ((True, False), (False, True)):
                with self.subTest(adapter=adapter_present, library=library_present):
                    if adapter_present:
                        adapter.write_text("# adapter\n", encoding="utf-8")
                    elif adapter.exists():
                        adapter.unlink()
                    if library_present:
                        library.write_text("# library\n", encoding="utf-8")
                    elif library.exists():
                        library.unlink()
                    with mock.patch.object(
                        rollback, "PRODUCTION_QUIESCENCE_ADAPTER_PATH", adapter
                    ), mock.patch.object(
                        rollback, "PRODUCTION_QUIESCENCE_LIBRARY_PATH", library
                    ), mock.patch.object(
                        rollback,
                        "_import_verified_adapter_module_from_path",
                        side_effect=AssertionError("must not import incomplete artifact set"),
                    ):
                        with self.assertRaises(
                            rollback.QuiescenceAdapterUnavailableError
                        ) as cm:
                            rollback._load_verified_production_quiescence_adapters()
                    self.assertIn("incomplete", str(cm.exception).lower())

    def test_phase1_loader_rejects_symlink_nonregular_owner_mode_and_parent(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            artifact = tmp / "adapter.py"
            artifact.write_text("# adapter\n", encoding="utf-8")
            digest = hashlib.sha256(artifact.read_bytes()).hexdigest()

            def fake_stat(mode, uid=0, gid=0):
                return SimpleNamespace(st_mode=mode, st_uid=uid, st_gid=gid)

            root_file = fake_stat(0o100644)
            root_dir = fake_stat(0o040755)
            cases = [
                ("symlink", fake_stat(0o120777), root_dir, "regular non-symlink"),
                ("directory", fake_stat(0o040755), root_dir, "regular non-symlink"),
                ("uid", fake_stat(0o100644, uid=1000), root_dir, "root-owned"),
                ("gid", fake_stat(0o100644, gid=1000), root_dir, "root-owned"),
                ("group-writable", fake_stat(0o100664), root_dir, "not be group/world writable"),
                ("world-writable", fake_stat(0o100646), root_dir, "not be group/world writable"),
                ("parent-uid", root_file, fake_stat(0o040755, uid=1000), "parent"),
                ("parent-mode", root_file, fake_stat(0o040775), "parent"),
                ("parent-symlink", root_file, fake_stat(0o120777), "parent"),
                ("parent-nondir", root_file, root_file, "parent"),
            ]
            for label, file_st, parent_st, expected in cases:
                with self.subTest(case=label):
                    def fake_lstat(path, _file=file_st, _parent=parent_st):
                        return _file if Path(path) == artifact else _parent

                    with mock.patch.object(
                        rollback, "_safe_lstat", side_effect=fake_lstat
                    ):
                        with self.assertRaises(
                            rollback.QuiescenceAdapterUnavailableError
                        ) as cm:
                            rollback._validate_trusted_root_artifact(artifact, digest)
                    self.assertIn(expected, str(cm.exception).lower())

            with mock.patch.object(
                rollback,
                "_safe_lstat",
                side_effect=lambda path: root_file if Path(path) == artifact else root_dir,
            ):
                self.assertEqual(
                    rollback._validate_trusted_root_artifact(artifact, digest), digest
                )

    def test_phase1_loader_rejects_adapter_and_library_hash_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            artifact = Path(td) / "artifact.py"
            artifact.write_text("# content\n", encoding="utf-8")
            root_file = SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0)
            root_dir = SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0)
            with mock.patch.object(
                rollback,
                "_safe_lstat",
                side_effect=lambda path: root_file if Path(path) == artifact else root_dir,
            ):
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                    rollback._validate_trusted_root_artifact(artifact, "0" * 64)
                self.assertIn("hash mismatch", str(cm.exception).lower())
                self.assertEqual(
                    rollback._validate_trusted_root_artifact(
                        artifact, hashlib.sha256(artifact.read_bytes()).hexdigest()
                    ),
                    hashlib.sha256(artifact.read_bytes()).hexdigest(),
                )

    def _write_adapter_module(self, tmp: Path, *, classes_source: str) -> Path:
        path = tmp / "adapter.py"
        path.write_text(classes_source, encoding="utf-8")
        return path

    def _valid_adapter_source(self) -> str:
        methods = "\n".join(
            f"    def {name}(self, *args, **kwargs):\n        return None"
            for name in rollback.QUIESCENCE_CONTROL_ADAPTER_REQUIRED_METHODS
        )
        verifier_methods = "\n".join(
            f"    def {name}(self, *args, **kwargs):\n        return None"
            for name in rollback.QUIESCENCE_VERIFIER_REQUIRED_METHODS
        )
        header = (
            f"PACKAGE_FORMAT = {rollback.QUIESCENCE_PACKAGE_FORMAT!r}\n"
            f"PACKAGE_FORMAT_VERSION = {rollback.QUIESCENCE_PACKAGE_FORMAT_VERSION!r}\n"
            f"PACKAGE_VERSION = {rollback.QUIESCENCE_PACKAGE_VERSION!r}\n"
            f"ADAPTER_CONTRACT_VERSION = {rollback.QUIESCENCE_ADAPTER_CONTRACT_VERSION!r}\n"
            f"TARGET_CONTRACT_VERSION = {rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION!r}\n"
            f"MANIFEST_SCHEMA_READ = {tuple(sorted(rollback.SUPPORTED_SCHEMA_VERSIONS))!r}\n"
            f"MANIFEST_SCHEMA_WRITE = {rollback.SCHEMA_VERSION!r}\n"
            f"QUIESCENCE_STATE_SCHEMA_VERSION = {rollback.QUIESCENCE_STATE_SCHEMA_VERSION!r}\n"
            f"QUIESCENCE_EVIDENCE_SCHEMA_VERSION = {rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION!r}\n"
            f"SUPPORTED_COOLIFY_RUNTIME_PROFILES = {rollback.QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES!r}\n"
            f"COOLIFY_RUNTIME_PROFILE_ID = {rollback.QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES[0]!r}\n"
            f"COOLIFY_RUNTIME_PROFILES = {{COOLIFY_RUNTIME_PROFILE_ID: {{'version': COOLIFY_RUNTIME_PROFILE_ID, 'cleanup_semantics_verified': True}}}}\n\n"
        )
        return (
            header
            + "class ProductionHostControlAdapter:\n"
            + methods
            + "\n\nclass ProductionIndependentQuiescenceVerifier:\n"
            + verifier_methods
            + "\n"
        )

    def _patch_loader_constants(
        self,
        stack,
        adapter_path: Path,
        library_path: Path,
        *,
        helper_path: Path | None = None,
        manifest_path: Path | None = None,
    ):
        helper_bytes = SCRIPT_PATH.read_bytes()
        library_path.write_bytes(helper_bytes)
        helper_path = helper_path or (library_path.parent / "canonical-helper.py")
        helper_path.write_bytes(helper_bytes)
        manifest_path = manifest_path or (library_path.parent / "package-manifest.json")
        manifest_path.write_bytes(
            rollback.build_quiescence_package_manifest_bytes(
                helper_bytes,
                adapter_path.read_bytes(),
                helper_path=helper_path,
                library_path=library_path,
                adapter_path=adapter_path,
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_HELPER_PATH", helper_path)
        )
        stack.enter_context(
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_ADAPTER_PATH", adapter_path)
        )
        stack.enter_context(
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_LIBRARY_PATH", library_path)
        )
        stack.enter_context(
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH", manifest_path)
        )
        stack.enter_context(
            mock.patch.object(rollback, "__file__", str(helper_path))
        )
        root_file = SimpleNamespace(
            st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1, st_dev=1, st_ino=2
        )
        root_dir = SimpleNamespace(
            st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1
        )
        trusted_files = {helper_path, adapter_path, library_path, manifest_path}

        def fake_lstat(path):
            p = Path(path)
            if p in trusted_files:
                return root_file
            return root_dir

        stack.enter_context(mock.patch.object(rollback, "_safe_lstat", side_effect=fake_lstat))
        stack.enter_context(mock.patch.object(rollback, "_safe_fstat", return_value=root_file))

    def test_phase1_loader_imports_verified_pair_with_contract_marker(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            adapter = self._write_adapter_module(
                tmp, classes_source=self._valid_adapter_source()
            )
            library = tmp / "library.py"
            library.write_text("# synthetic library\n", encoding="utf-8")
            with contextlib.ExitStack() as stack:
                self._patch_loader_constants(stack, adapter, library)
                pair = rollback._load_verified_production_quiescence_adapters()
            self.assertIsNotNone(pair)
            control, verifier = pair
            self.assertEqual(type(control).__name__, "ProductionHostControlAdapter")
            self.assertEqual(
                type(verifier).__name__, "ProductionIndependentQuiescenceVerifier"
            )
            self.assertIsNot(control, verifier)
            self.assertTrue(control._courtzon_verified_production_artifact)
            self.assertTrue(verifier._courtzon_verified_production_artifact)
            self.assertFalse(control is verifier)

    def test_phase1_loader_rejects_malformed_adapter_module_or_contract(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            library = tmp / "library.py"
            library.write_text("# synthetic library\n", encoding="utf-8")
            cases = [
                ("missing-verifier", "class Control:\n    pass\n", "expected adapter classes"),
                ("syntax-error", "class Control(:\n", "failed to load"),
            ]
            for label, source, expected in cases:
                with self.subTest(case=label):
                    adapter = tmp / f"{label}.py"
                    adapter.write_text(source, encoding="utf-8")
                    with contextlib.ExitStack() as stack:
                        self._patch_loader_constants(stack, adapter, library)
                        with self.assertRaises(
                            rollback.QuiescenceAdapterUnavailableError
                        ) as cm:
                            rollback._load_verified_production_quiescence_adapters()
                    self.assertIn(expected, str(cm.exception).lower())

        class MissingMethod:
            def ensure_available(self):
                pass

        valid_verifier = FakeQuiescenceVerifier()
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback._validate_quiescence_adapter_pair(MissingMethod(), valid_verifier)
        same = FakeQuiescenceControlAdapter()
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback._validate_quiescence_adapter_pair(same, same)
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback._validate_quiescence_adapter_pair(None, valid_verifier)

    def test_phase1_repository_adapter_contract_and_three_gate_alignment(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        self.assertTrue(adapter_path.is_file())
        spec = importlib.util.spec_from_file_location(
            "courtzon_repo_adapter_phase1_check", adapter_path
        )
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        adapter_module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(adapter_module)
        self.assertEqual(
            tuple(adapter_module.EXPECTED_GATE_PATHS),
            tuple(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
        )
        self.assertEqual(len(adapter_module.EXPECTED_GATE_PATHS), 3)
        self.assertIn(
            "/etc/cron.d/docker-builder-prune", adapter_module.EXPECTED_GATE_PATHS
        )
        with tempfile.TemporaryDirectory() as td:
            library = Path(td) / "library.py"
            library.write_bytes(b"# synthetic library\n")
            with contextlib.ExitStack() as stack:
                self._patch_loader_constants(stack, adapter_path, library)
                pair = rollback._load_verified_production_quiescence_adapters()
                self.assertIsNotNone(pair)
                self.assertEqual(type(pair[0]).__name__, "ProductionHostControlAdapter")
                self.assertEqual(
                    type(pair[1]).__name__, "ProductionIndependentQuiescenceVerifier"
                )
                self.assertTrue(pair[0]._courtzon_verified_production_artifact)
                self.assertTrue(pair[1]._courtzon_verified_production_artifact)

    def test_phase1_no_cli_env_or_caller_path_adapter_selection(self):
        parser = rollback.build_parser()
        for argv in (
            ["restore", "--apply", "--adapter", "/tmp/fake.py"],
            ["restore", "--apply", "--quiescence-adapter", "/tmp/fake.py"],
            ["restore", "--apply", "--adapter-path", "/tmp/fake.py"],
            ["recover", "--acquisition-id", "acq-" + "a" * 32, "--confirm", rollback.QUIESCENCE_RECOVERY_CONFIRMATION, "--adapter", "/tmp/fake.py"],
        ):
            with self.subTest(argv=argv):
                with self.assertRaises(SystemExit) as cm:
                    parser.parse_args(argv)
                self.assertEqual(cm.exception.code, 2)
        with mock.patch.object(rollback.os.path, "lexists", return_value=False), mock.patch.dict(
            "os.environ",
            {"COURTZON_QUIESCENCE_ADAPTER": "/tmp/fake.py", "COURTZON_TEST_ADAPTER": "1"},
            clear=False,
        ):
            self.assertIsInstance(
                rollback.get_active_quiescence_control_adapter(),
                rollback.UnavailableQuiescenceControlAdapter,
            )
            self.assertIsInstance(
                rollback.get_active_quiescence_verifier(),
                rollback.UnavailableQuiescenceVerifier,
            )

    # ------------------------------------------------------------------
    # State/manifest binding, context contract, refusals
    # ------------------------------------------------------------------

    def test_phase1_verified_production_adapters_require_canonical_state_and_manifest(self):
        marked = FakeQuiescenceControlAdapter()
        marked._courtzon_verified_production_artifact = True
        rollback._assert_verified_production_state_binding(
            marked, rollback.PRODUCTION_QUIESCENCE_STATE_DIR
        )
        rollback._assert_verified_production_manifest_binding(
            marked, rollback.PRODUCTION_ROLLBACK_MANIFEST_PATH
        )
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback._assert_verified_production_state_binding(marked, tmp / "quiescence")
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback._assert_verified_production_manifest_binding(
                    marked, tmp / "manifest.json"
                )
            store = rollback.QuiescenceStateStore(tmp / "quiescence")
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback.QuiescenceManager(store, marked, FakeQuiescenceVerifier())
            self.assertFalse((tmp / "quiescence").exists())

    def test_phase1_build_restore_context_uses_three_gate_complete_contract_v1_and_v2(self):
        for label, builder in (("v1", manifest_v1), ("v2", manifest_v2)):
            with self.subTest(schema=label), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                entries = manifest_entries()
                manifest_path = tmp / "manifest.json"
                manifest_bytes = (
                    json.dumps(builder(entries), indent=2, sort_keys=True) + "\n"
                ).encode("utf-8")
                manifest_path.write_bytes(manifest_bytes)
                entry = entries[1]
                context = rollback.build_restore_quiescence_context(
                    PROJECT, manifest_path, entry
                )
                self.assertEqual(
                    context["expected_host_gates"],
                    list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
                )
                self.assertEqual(len(context["expected_host_gates"]), 3)
                self.assertIn(
                    "/etc/cron.d/docker-builder-prune", context["expected_host_gates"]
                )
                self.assertEqual(context["role"], "previous")
                self.assertEqual(context["deployment_id"], entry["deployment_id"])
                self.assertEqual(context["commit"], entry["commit"])
                self.assertEqual(
                    context["manifest_sha256"],
                    hashlib.sha256(manifest_bytes).hexdigest(),
                )
                for svc in rollback.ROLLBACK_SERVICES:
                    self.assertEqual(
                        context["protected_images"][svc],
                        {
                            "ref": entry["services"][svc]["retained_ref"],
                            "image_id": entry["services"][svc]["image_id"],
                        },
                    )
                default_context = rollback.make_quiescence_context(
                    project=PROJECT,
                    role="current",
                    deployment_id=1574,
                    commit=COMMITS[0],
                    manifest_sha256=hashlib.sha256(manifest_bytes).hexdigest(),
                    protected_images={
                        svc: {
                            "ref": entries[0]["services"][svc]["retained_ref"],
                            "image_id": entries[0]["services"][svc]["image_id"],
                        }
                        for svc in rollback.ROLLBACK_SERVICES
                    },
                )
                self.assertEqual(
                    default_context["expected_host_gates"],
                    list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
                )
                self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_phase1_restore_refuses_tampered_partial_artifacts_without_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _configured = self._fixture(tmp)
            compose_file = Path(args.compose_file)
            manifest_before = manifest_path.read_bytes()
            compose_before = compose_file.read_bytes()
            adapter_file = tmp / "untrusted-adapter.py"
            adapter_file.write_text("# untrusted\n", encoding="utf-8")
            with mock.patch.object(
                rollback, "PRODUCTION_QUIESCENCE_ADAPTER_PATH", adapter_file
            ), mock.patch.object(
                rollback,
                "PRODUCTION_QUIESCENCE_LIBRARY_PATH",
                tmp / "missing-library.py",
            ):
                with self._refusal_mocks() as mocks:
                    with self.assertRaises(
                        rollback.QuiescenceAdapterUnavailableError
                    ) as cm:
                        rollback.cmd_restore(args)
            self.assertIn("incomplete", str(cm.exception).lower())
            for mocked in mocks.values():
                mocked.assert_not_called()
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertEqual(compose_file.read_bytes(), compose_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            self.assertFalse((tmp / "quiescence").exists())
            self.assertFalse((tmp / ".courtzon-rollback.lock").exists())

    def test_phase1_restore_rejects_contract_invalid_adapter_before_state_or_side_effects(self):
        class BrokenControl:
            def ensure_available(self):
                return None

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, _manifest_path, _compose_file = self._fixture(tmp)
            with self._refusal_mocks() as mocks:
                with mock.patch.object(
                    rollback,
                    "get_active_quiescence_control_adapter",
                    return_value=BrokenControl(),
                ), mock.patch.object(
                    rollback,
                    "get_active_quiescence_verifier",
                    return_value=FakeQuiescenceVerifier(),
                ):
                    with self.assertRaises(
                        rollback.QuiescenceAdapterUnavailableError
                    ) as cm:
                        rollback.cmd_restore(args)
            self.assertIn("contract invalid", str(cm.exception).lower())
            for mocked in mocks.values():
                mocked.assert_not_called()
            self.assertFalse((tmp / "quiescence").exists())
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())

    def test_phase1_restore_rejects_replayed_or_invalid_evidence_before_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _compose_file = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            with self._refusal_mocks(allow_helper_lock=True) as mocks:
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    stack.enter_context(
                        mock.patch.object(
                            rollback.QuiescenceManager,
                            "verify_held_for_rollback",
                            side_effect=rollback.QuiescenceEvidenceError(
                                "replayed or mismatched quiescence evidence"
                            ),
                        )
                    )
                    with self.assertRaises(rollback.RollbackError) as cm:
                        rollback.cmd_restore(args)
            self.assertIn("replayed", str(cm.exception).lower())
            for mocked in mocks.values():
                mocked.assert_not_called()
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_rejects_manifest_change_after_authorization_before_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _compose_file = self._fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback

            def verify_then_mutate(manager, lease, **kwargs):
                result = original_verify(manager, lease, **kwargs)
                manifest_path.write_text(
                    json.dumps(manifest_v1(manifest_entries()), indent=0),
                    encoding="utf-8",
                )
                return result

            with self._refusal_mocks(allow_helper_lock=True) as mocks:
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    stack.enter_context(
                        mock.patch.object(
                            rollback.QuiescenceManager,
                            "verify_held_for_rollback",
                            new=verify_then_mutate,
                        )
                    )
                    with self.assertRaises(rollback.RollbackError) as cm:
                        rollback.cmd_restore(args)
            self.assertIn("manifest file changed", str(cm.exception).lower())
            for mocked in mocks.values():
                mocked.assert_not_called()
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    # ------------------------------------------------------------------
    # Restore lifecycle, revalidation, transactional failure windows
    # ------------------------------------------------------------------

    def test_phase1_restore_passes_with_verified_held_and_transactional_evidence_lifecycle(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            writes = []
            events = []
            original_write = rollback.write_json_atomic

            def capture_write(path, payload, *a, **k):
                writes.append((str(path), copy.deepcopy(payload)))
                return original_write(path, payload, *a, **k)

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            orig_release = adapter.release_cleanup_gates
            orig_post = verifier.verify_post_rollback

            def release_tracked(context):
                events.append("release_cleanup_gates")
                return orig_release(context)

            def post_tracked(context, *, protected_images, container_states):
                events.append("verify_post_rollback")
                return orig_post(
                    context,
                    protected_images=protected_images,
                    container_states=container_states,
                )

            adapter.release_cleanup_gates = release_tracked
            verifier.verify_post_rollback = post_tracked
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(rollback, "write_json_atomic", side_effect=capture_write)
                )
                stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                rc = rollback.cmd_restore(args)
            self.assertEqual(rc, 0)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(state["release"]["result"], "RELEASED")
            ev = json.loads((tmp / "evidence" / "last-restore.json").read_text(encoding="utf-8"))
            self.assertEqual(ev["result"], "PASS")
            self.assertEqual(ev["lifecycle_phase"], "released_pass")
            self.assertTrue(ev["quiescence"]["verified_after_lock"])
            self.assertTrue(ev["quiescence"]["verified_before_override"])
            self.assertTrue(ev["quiescence"]["verified_before_critical_section"])
            self.assertTrue(ev["quiescence"]["verified_after_critical_section"])
            self.assertTrue(ev["quiescence"]["critical_section_completed"])
            self.assertTrue(ev["post_restore_verified"])
            self.assertEqual(ev["post_rollback_evidence_hash"], ev["quiescence"]["post_rollback_evidence_hash"])
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            results = [item[1].get("result") for item in writes if item[0].endswith(".json") and "last-restore" not in item[0]]
            self.assertIn("IN_PROGRESS", results)
            self.assertIn("POST_VERIFIED_RELEASE_PENDING", results)
            self.assertEqual(results[-1], "PASS")
            phases = [item[1].get("lifecycle_phase") for item in writes]
            self.assertIn("pre_destructive_held", phases)
            self.assertIn("critical_section_pre_up", phases)
            self.assertIn("post_rollback_verified_release_pending", phases)
            self.assertEqual(events, ["verify_post_rollback", "release_cleanup_gates"])
            self.assertTrue(any("up" in call for call in runtime["capture_calls"]))

    def test_phase1_restore_initial_evidence_is_persisted_before_override_write(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            observed = {}
            original_write_text = rollback.write_text_atomic_safe

            def inspect_then_write(path, content):
                evidence_files = list((tmp / "evidence").glob("restore-*.json"))
                observed["count"] = len(evidence_files)
                if evidence_files:
                    observed["payload"] = json.loads(
                        evidence_files[0].read_text(encoding="utf-8")
                    )
                return original_write_text(path, content)

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback,
                        "write_text_atomic_safe",
                        side_effect=inspect_then_write,
                    )
                )
                stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                self.assertEqual(rollback.cmd_restore(args), 0)
            self.assertEqual(observed["count"], 1)
            self.assertEqual(observed["payload"]["result"], "IN_PROGRESS")
            self.assertEqual(
                observed["payload"]["lifecycle_phase"], "pre_destructive_held"
            )
            self.assertEqual(
                observed["payload"]["quiescence"]["acquisition_id"],
                json.loads(
                    (tmp / "quiescence" / "state.json").read_text(encoding="utf-8")
                )["release"]["acquisition_id"],
            )

    def test_phase1_restore_fails_closed_on_held_loss_after_lock_before_inspection(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, _manifest_path, _compose = self._fixture(tmp)
            with self._refusal_mocks(allow_helper_lock=True) as mocks:
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    stack.enter_context(
                        mock.patch.object(
                            rollback.QuiescenceManager,
                            "verify_held_for_rollback",
                            side_effect=rollback.QuiescenceNotHeldError(
                                "quiescence HELD lost after lock"
                            ),
                        )
                    )
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(args)
            for mocked in mocks.values():
                mocked.assert_not_called()
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))

    def test_phase1_restore_fails_closed_on_held_loss_before_override_write(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}

            def fail_second(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] == 1:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost before override write")

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                runtime = self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager,
                        "verify_held_for_rollback",
                        new=fail_second,
                    )
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("held lost", str(cm.exception).lower())
            self.assertFalse((tmp / "override.yml").exists())
            self.assertEqual(runtime["capture_calls"], [])
            self.assertEqual(runtime["states_calls"], [])
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            evidence_files = list((tmp / "evidence").glob("restore-*.json"))
            self.assertEqual(len(evidence_files), 1)
            ev = json.loads(evidence_files[0].read_text(encoding="utf-8"))
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["failure_phase"], "pre_destructive_held")
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))

    def test_phase1_restore_fails_closed_on_held_loss_before_critical_section(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}

            def fail_third(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] <= 2:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost before critical section")

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager,
                        "verify_held_for_rollback",
                        new=fail_third,
                    )
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("critical section", str(cm.exception).lower())
            self.assertTrue((tmp / "override.yml").exists())
            self.assertTrue(any("config" in call for call in runtime["capture_calls"]))
            self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["failure_phase"], "held_revalidated_before_override")
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))

    def test_phase1_restore_fails_closed_on_compose_config_failure(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                runtime = self._install_runtime(
                    stack, entries, configured, config_rc=1
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("config validation failed", str(cm.exception).lower())
            self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
            self.assertTrue((tmp / "override.yml").exists())
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["lifecycle_phase"], "failed")
            self.assertEqual(ev["failure_phase"], "held_revalidated_before_override")
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))

    def test_phase1_restore_fails_closed_on_compose_up_failure(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(stack, entries, configured, up_rc=1)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("compose up failed", str(cm.exception).lower())
            self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["compose_up"]["exit_code"], 1)
            self.assertEqual(ev["failure_phase"], "container_critical_section")
            self.assertFalse(ev["post_restore_verified"])
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_fails_closed_on_health_timeout(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp, wait_seconds=0)
            unhealthy = self._healthy_target_states(entries[1])
            unhealthy["frontend"][0]["health"] = "unhealthy"
            verifier = FakeQuiescenceVerifier()
            adapter = FakeQuiescenceControlAdapter()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured, states_after=unhealthy)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("timed out", str(cm.exception).lower())
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["failure_phase"], "container_critical_section")
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_fails_closed_on_restored_image_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            mismatch = self._healthy_target_states(entries[1])
            mismatch["frontend"][0]["image_id"] = "sha256:" + "0" * 64
            verifier = FakeQuiescenceVerifier()
            adapter = FakeQuiescenceControlAdapter()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured, states_after=mismatch)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("image id mismatch", str(cm.exception).lower())
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())

    def test_phase1_restore_fails_closed_on_post_critical_held_loss(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}

            def fail_fourth(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] <= 3:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost after critical section")

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager,
                        "verify_held_for_rollback",
                        new=fail_fourth,
                    )
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("after critical section", str(cm.exception).lower())
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertIn("compose_up", ev)
            self.assertEqual(ev["failure_phase"], "container_critical_section")
            self.assertFalse(ev["post_restore_verified"])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_fails_closed_on_protected_image_loss_before_post_verify(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            base_inspect = make_inspect_image()
            state = {"up_done": False}
            original_capture = None
            verifier = FakeQuiescenceVerifier()
            adapter = FakeQuiescenceControlAdapter()

            def inspect_after_up(ref):
                if state["up_done"]:
                    return {"id": "sha256:" + "0" * 64, "repo_digests": [], "created": created_for_commit(COMMITS[1])}
                return base_inspect(ref)

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(
                    stack, entries, configured, inspect_image_fn=inspect_after_up
                )
                # Wrap the capture mock side effect after installation.
                fake_capture = rollback.docker_capture.side_effect
                def capture_wrapper(command, **kwargs):
                    if "up" in command:
                        state["up_done"] = True
                    return fake_capture(command, **kwargs)
                stack.enter_context(
                    mock.patch.object(rollback, "docker_capture", side_effect=capture_wrapper)
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("independently verified", str(cm.exception).lower())
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            state_payload = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state_payload["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertFalse(ev["post_restore_verified"])

    def test_phase1_restore_fails_closed_on_post_rollback_verifier_failure(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            verifier.fail["verify_post_rollback"] = rollback.QuiescenceEvidenceError(
                "post-rollback verifier rejected state"
            )
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("post-rollback", str(cm.exception).lower())
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertFalse(ev["post_restore_verified"])
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_fails_closed_on_release_failure_preserving_post_verified_evidence(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            adapter.fail["release_cleanup_gates"] = RuntimeError("release gate failure")
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("release", str(cm.exception).lower())
            self.assertNotIn("PASS", str(cm.exception))
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertTrue(ev["post_restore_verified"])
            self.assertIn("post_rollback_evidence_hash", ev)
            self.assertEqual(ev["failure_phase"], "post_rollback_verified_release_pending")
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIn("release", state.get("recovery_reason", "").lower())

    def test_phase1_restore_fails_closed_on_initial_and_pre_up_evidence_write_failures(self):
        for label, fail_call in (("initial", 1), ("pre-up", 2)):
            with self.subTest(call=fail_call), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                args, entries, _manifest_path, configured = self._fixture(tmp)
                calls = {"count": 0}
                original_write = rollback.write_json_atomic

                def fail_nth(path, payload, *a, _n=fail_call, **k):
                    calls["count"] += 1
                    if calls["count"] == _n:
                        raise OSError(f"simulated evidence write failure {label}")
                    return original_write(path, payload, *a, **k)

                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    runtime = self._install_runtime(stack, entries, configured)
                    stack.enter_context(
                        mock.patch.object(
                            rollback, "write_json_atomic", side_effect=fail_nth
                        )
                    )
                    with self.assertRaises(rollback.RollbackError) as cm:
                        rollback.cmd_restore(args)
                self.assertIn("simulated evidence write failure", str(cm.exception).lower())
                self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
                if fail_call == 1:
                    self.assertFalse((tmp / "override.yml").exists())
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase1_restore_fails_closed_on_post_verify_evidence_write_without_release(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            calls = {"count": 0}
            original_write = rollback.write_json_atomic

            def fail_third(path, payload, *a, **k):
                calls["count"] += 1
                if calls["count"] == 3:
                    raise OSError("simulated post-verify evidence write failure")
                return original_write(path, payload, *a, **k)

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback, "write_json_atomic", side_effect=fail_third
                    )
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("post-verify evidence", str(cm.exception).lower())
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            self.assertNotIn("verify_release_complete", [n for n, _ in verifier.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())

    def test_phase1_restore_final_evidence_write_failure_after_release_never_reports_pass(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest_path, configured = self._fixture(tmp)
            calls = {"count": 0}
            original_write = rollback.write_json_atomic

            def fail_final_pass(path, payload, *a, **k):
                if payload.get("result") == "PASS":
                    raise OSError("simulated final PASS evidence write failure")
                return original_write(path, payload, *a, **k)

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback, "write_json_atomic", side_effect=fail_final_pass
                    )
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("final pass evidence", str(cm.exception).lower())
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["failure_phase"], "released_pass")
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(state["release"]["result"], "RELEASED")

    def test_phase1_restore_rejects_manifest_change_before_critical_section(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._fixture(tmp)

            def mutate_manifest(project, mp, entry, **kwargs):
                manifest_path.write_text(
                    json.dumps(manifest_v1(entries), indent=0),
                    encoding="utf-8",
                )
                return entry

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(
                    stack, entries, configured, revalidate_fn=mutate_manifest
                )
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.cmd_restore(args)
            self.assertIn("manifest file changed during restore revalidation", str(cm.exception).lower())
            self.assertTrue((tmp / "override.yml").exists())
            self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    # ------------------------------------------------------------------
    # Explicit recovery CLI / failure recovery paths
    # ------------------------------------------------------------------

    def test_phase1_recover_cli_requires_exact_acquisition_id_and_confirmation(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            for acq, confirm in (
                ("bad-id", rollback.QUIESCENCE_RECOVERY_CONFIRMATION),
                ("acq-" + "a" * 32, "WRONG_CONFIRMATION"),
            ):
                with self.subTest(acq=acq, confirm=confirm):
                    with self.assertRaises(rollback.QuiescenceRecoveryError):
                        rollback.cmd_recover(
                            SimpleNamespace(
                                project=PROJECT,
                                state_dir=str(tmp),
                                acquisition_id=acq,
                                confirm=confirm,
                            )
                        )
            for argv in (
                ["--state-dir", str(tmp), "recover"],
                [
                    "--state-dir",
                    str(tmp),
                    "recover",
                    "--acquisition-id",
                    "acq-" + "a" * 32,
                ],
            ):
                with self.subTest(argv=argv):
                    with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                        with self.assertRaises(SystemExit) as cm:
                            rollback.main(argv)
                        self.assertEqual(cm.exception.code, 2)
            self.assertFalse((tmp / "quiescence").exists())

    def test_phase1_recover_cli_rejects_idle_wrong_acq_missing_and_corrupt_state(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with contextlib.ExitStack() as stack:
                adapter, verifier = self._patch_adapters(stack)
                # Missing state file: no release claimed and no state.json created.
                with self.assertRaises(rollback.QuiescenceRecoveryError) as cm:
                    rollback.cmd_recover(
                        self._recover_args(tmp, "acq-" + "a" * 32)
                    )
                self.assertIn("missing", str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())

            with tempfile.TemporaryDirectory() as td2:
                tmp2 = Path(td2)
                store, adapter, verifier, manager, context = make_quiescence_test_env(tmp2)
                lease = manager.acquire(context)
                release_quiescence_cleanly(manager, lease, context, verifier=verifier)
                state_before = (tmp2 / "quiescence" / "state.json").read_bytes()
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                    with self.assertRaises(rollback.QuiescenceRecoveryError):
                        rollback.cmd_recover(
                            self._recover_args(tmp2, lease["acquisition_id"])
                        )
                self.assertEqual(
                    (tmp2 / "quiescence" / "state.json").read_bytes(), state_before
                )

            with tempfile.TemporaryDirectory() as td3:
                tmp3 = Path(td3)
                _store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp3)
                state_before = (tmp3 / "quiescence" / "state.json").read_bytes()
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                    with self.assertRaises(rollback.QuiescenceOwnershipError):
                        rollback.cmd_recover(
                            self._recover_args(tmp3, "acq-" + "f" * 32)
                        )
                self.assertEqual(
                    (tmp3 / "quiescence" / "state.json").read_bytes(), state_before
                )

            with tempfile.TemporaryDirectory() as td4:
                tmp4 = Path(td4)
                qdir = tmp4 / "quiescence"
                qdir.mkdir(parents=True)
                (qdir / "state.json").write_text("{corrupt-json", encoding="utf-8")
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    with self.assertRaises(rollback.QuiescenceRecoveryError) as cm:
                        rollback.cmd_recover(self._recover_args(tmp4, "acq-" + "b" * 32))
                self.assertIn("corrupt", str(cm.exception).lower())
                state = json.loads((qdir / "state.json").read_text(encoding="utf-8"))
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertIsNone(state.get("acquisition_id"))
                self.assertIsNone(state.get("release"))

    def test_phase1_recover_cli_releases_crashed_acquisition_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v1(entries), indent=2, sort_keys=True).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            lease = manager.acquire(context)
            acquisition_id = lease["acquisition_id"]
            manager._release_owner_lock_handle()  # simulate crash leaving HELD state/lock free
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with contextlib.redirect_stdout(io.StringIO()) as out:
                    rc = rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
                self.assertEqual(rc, rollback.EXIT_HEALTHY)
                payload = json.loads(out.getvalue())
                self.assertEqual(payload["result"], "PASS")
                self.assertEqual(payload["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertEqual(
                    payload["recovery"]["recovery_result"],
                    "EXPLICIT_RECOVERY_RELEASED",
                )
                self.assertEqual(
                    payload["operator_identity"],
                    rollback.QUIESCENCE_RECOVERY_OPERATOR_IDENTITY,
                )
                self.assertIn(
                    "release_cleanup_gates", [n for n, _ in adapter.calls]
                )
                self.assertIn(
                    "verify_release_complete", [n for n, _ in verifier.calls]
                )
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertEqual(
                    state["release"]["result"], "EXPLICIT_RECOVERY_RELEASED"
                )
                self.assertTrue(state["release"]["explicit_recovery"])
                history_targets = [item["to"] for item in state["transition_history"]]
                self.assertEqual(
                    history_targets[-3:],
                    [
                        rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                        rollback.QUIESCENCE_STATE_RELEASING,
                        rollback.QUIESCENCE_STATE_IDLE,
                    ],
                )
                state_bytes = (tmp / "quiescence" / "state.json").read_bytes()
                releases_before = [n for n, _ in adapter.calls].count(
                    "release_cleanup_gates"
                )
                with contextlib.redirect_stdout(io.StringIO()) as out2:
                    rc2 = rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
                self.assertEqual(rc2, rollback.EXIT_HEALTHY)
                payload2 = json.loads(out2.getvalue())
                self.assertEqual(
                    payload2["recovery"]["recovery_result"], "ALREADY_RECOVERED_IDLE"
                )
                self.assertTrue(payload2["recovery"]["idempotent_noop"])
                self.assertEqual(
                    (tmp / "quiescence" / "state.json").read_bytes(), state_bytes
                )
                self.assertEqual(
                    [n for n, _ in adapter.calls].count("release_cleanup_gates"),
                    releases_before,
                )
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)

    def test_phase1_recover_cli_transitions_recovery_required_and_records_operator(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            _store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp)
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with contextlib.redirect_stdout(io.StringIO()):
                    rc = rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
            self.assertEqual(rc, rollback.EXIT_HEALTHY)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(state["release"]["result"], "EXPLICIT_RECOVERY_RELEASED")
            self.assertEqual(
                state["release"]["operator_identity"],
                rollback.QUIESCENCE_RECOVERY_OPERATOR_IDENTITY,
            )
            self.assertTrue(state["release"]["explicit_recovery"])
            self.assertIsNone(state["release"]["critical_section_completed"])
            last_transitions = state["transition_history"][-3:]
            self.assertEqual(
                [item["to"] for item in last_transitions],
                [
                    rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    rollback.QUIESCENCE_STATE_RELEASING,
                    rollback.QUIESCENCE_STATE_IDLE,
                ],
            )
            self.assertEqual(
                last_transitions[-1]["actor"],
                rollback.QUIESCENCE_RECOVERY_OPERATOR_IDENTITY,
            )

    def test_phase1_recover_cli_failure_retains_recovery_required_and_retry_succeeds(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            _store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp)
            adapter.fail["release_cleanup_gates"] = RuntimeError("transient gate release failure")
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            partial_release = state.get("release") or {}
            self.assertTrue(partial_release.get("explicit_recovery"))
            self.assertNotEqual(partial_release.get("result"), "EXPLICIT_RECOVERY_RELEASED")
            self.assertNotIn("release_evidence_hash", partial_release)
            self.assertIn("transient gate release failure", state.get("recovery_reason", ""))
            adapter.fail.clear()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(
                        rollback.cmd_recover(self._recover_args(tmp, acquisition_id)),
                        rollback.EXIT_HEALTHY,
                    )
            state2 = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state2["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(
                state2["release"]["result"], "EXPLICIT_RECOVERY_RELEASED"
            )

    def test_phase1_recover_cli_refuses_held_lock_without_stealing_or_releasing(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp)
            store.lock_timeout = 0.1
            store.poll = 0.01
            original_constant = rollback.LOCK_TIMEOUT_SECONDS
            outcome = {}
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)

                def contender():
                    try:
                        rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
                        outcome["status"] = "recovered"
                    except Exception as exc:  # noqa: BLE001
                        outcome["status"] = type(exc).__name__

                with mock.patch.object(rollback, "LOCK_TIMEOUT_SECONDS", 0.1):
                    with store.owner_lock():
                        thread = threading.Thread(target=contender)
                        thread.start()
                        thread.join(timeout=2.0)
                        self.assertFalse(thread.is_alive())
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(outcome.get("status"), "QuiescenceLockTimeoutError")
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIsNone(state.get("release"))
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            self.assertTrue(store.lock_path.exists())

    def test_phase1_recover_cli_does_not_restore_or_touch_manifest_override_or_evidence_dir(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            _store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v1(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            compose = tmp / "compose.yml"
            compose.write_text("services: {}\n", encoding="utf-8")
            override = tmp / "override.yml"
            override.write_text("# partial override sentinel\n", encoding="utf-8")
            override_before = override.read_bytes()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                for name in (
                    "docker_capture",
                    "docker_check",
                    "write_text_atomic_safe",
                    "revalidate_restore_target",
                    "collect_compose_container_states",
                    "run_backend_node_health",
                    "run_frontend_http_check",
                    "write_json_atomic",
                ):
                    stack.enter_context(
                        mock.patch.object(
                            rollback,
                            name,
                            side_effect=AssertionError(
                                f"recovery must not invoke restore operation {name}"
                            ),
                        )
                    )
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(
                        rollback.cmd_recover(self._recover_args(tmp, acquisition_id)),
                        rollback.EXIT_HEALTHY,
                    )
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertEqual(override.read_bytes(), override_before)
            self.assertFalse((tmp / "evidence").exists())
            self.assertEqual(
                rollback.QuiescenceStateStore(tmp / "quiescence").load_state()["state"],
                rollback.QUIESCENCE_STATE_IDLE,
            )

    def test_phase1_recover_cli_host_identity_mismatch_fails_closed_without_release(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            _store, adapter, verifier, acquisition_id, _context = self._make_recovery_required(tmp)
            adapter.fail["release_cleanup_gates"] = rollback.QuiescenceOwnershipError(
                "current host identity differs from acquisition host identity"
            )
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with self.assertRaises(rollback.QuiescenceError):
                    rollback.cmd_recover(self._recover_args(tmp, acquisition_id))
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertNotEqual(
                (state.get("release") or {}).get("result"),
                "EXPLICIT_RECOVERY_RELEASED",
            )
            self.assertNotIn("verify_release_complete", [n for n, _ in verifier.calls])

    def test_phase1_failed_restore_then_explicit_recovery_then_restore_retry_succeeds(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, manifest_path, configured = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            verifier.fail["verify_post_rollback"] = rollback.QuiescenceEvidenceError(
                "simulated post-rollback verification failure"
            )
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            failed_state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(
                failed_state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED
            )
            acquisition_id = failed_state["acquisition_id"]
            self.assertRegex(acquisition_id, rollback.QUIESCENCE_ACQUISITION_ID_RE)
            self.assertTrue((tmp / "override.yml").exists())
            first_override = (tmp / "override.yml").read_bytes()
            verifier.fail.clear()
            adapter.fail.clear()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(
                        rollback.cmd_recover(self._recover_args(tmp, acquisition_id)),
                        rollback.EXIT_HEALTHY,
                    )
            self.assertEqual((tmp / "override.yml").read_bytes(), first_override)
            self.assertEqual(
                rollback.QuiescenceStateStore(tmp / "quiescence").load_state()["state"],
                rollback.QUIESCENCE_STATE_IDLE,
            )
            adapter2 = FakeQuiescenceControlAdapter()
            verifier2 = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter2, verifier=verifier2)
                runtime = self._install_runtime(stack, entries, configured)
                stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                self.assertEqual(rollback.cmd_restore(args), 0)
            self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            final_state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(final_state["state"], rollback.QUIESCENCE_STATE_IDLE)
            self.assertEqual(final_state["release"]["result"], "RELEASED")
            ev = json.loads((tmp / "evidence" / "last-restore.json").read_text(encoding="utf-8"))
            self.assertEqual(ev["result"], "PASS")

    # ------------------------------------------------------------------
    # Compatibility / read-only / CLI
    # ------------------------------------------------------------------

    def test_phase1_manifest_v1_v2_read_only_dry_run_and_no_loader_side_effects(self):
        for label, builder in (("v1", manifest_v1), ("v2", manifest_v2)):
            with self.subTest(schema=label), tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                args, _entries, manifest_path, _compose = self._fixture(
                    tmp, manifest_builder=builder, apply=False
                )
                manifest_before = manifest_path.read_bytes()
                with mock.patch.object(
                    rollback,
                    "_load_verified_production_quiescence_adapters",
                    side_effect=AssertionError("read-only dry-run must not load adapter"),
                ), mock.patch.object(
                    rollback, "assert_host_prune_safe", return_value={"safe": True}
                ), mock.patch.object(
                    rollback, "require_valid_coolify_config", return_value=valid_config(5)
                ), mock.patch.object(
                    rollback, "require_valid_capacity", return_value={}
                ), mock.patch.object(
                    rollback,
                    "evaluate_manifest_entry",
                    return_value={"verified": True, "errors": [], "error_items": []},
                ), mock.patch.object(
                    rollback,
                    "write_text_atomic_safe",
                    side_effect=AssertionError("dry-run must not write override"),
                ), mock.patch.object(
                    rollback,
                    "write_json_atomic",
                    side_effect=AssertionError("dry-run must not write evidence"),
                ), mock.patch.object(
                    rollback,
                    "docker_capture",
                    side_effect=AssertionError("dry-run must not run docker"),
                ), contextlib.redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(rollback.cmd_restore(args), 0)
                payload = json.loads(out.getvalue())
                self.assertFalse(payload["apply"])
                self.assertEqual(
                    payload["compose_config_validation"],
                    "not_run_phase0_read_only_dry_run",
                )
                self.assertEqual(manifest_path.read_bytes(), manifest_before)
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertFalse((tmp / "quiescence").exists())

    def test_phase1_cli_compatibility_recover_parser_and_failure_exit_codes(self):
        parser = rollback.build_parser()
        for command in (
            "sync",
            "status",
            "status-refresh",
            "verify",
            "select",
            "render-restore",
            "restore",
            "recover",
        ):
            self.assertIn(command, parser._subparsers._group_actions[0].choices)
        for argv in (
            ["recover", "--acquisition-id", "acq-" + "a" * 32, "--confirm", rollback.QUIESCENCE_RECOVERY_CONFIRMATION, "--force"],
            ["recover", "--acquisition-id", "acq-" + "a" * 32, "--confirm", rollback.QUIESCENCE_RECOVERY_CONFIRMATION, "--skip-quiescence"],
            ["recover", "--acquisition-id", "acq-" + "a" * 32, "--confirm", rollback.QUIESCENCE_RECOVERY_CONFIRMATION, "--no-verify"],
        ):
            with self.subTest(argv=argv):
                with self.assertRaises(SystemExit) as cm:
                    parser.parse_args(argv)
                self.assertEqual(cm.exception.code, 2)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, manifest_path, _compose = self._fixture(tmp)
            manifest_before = manifest_path.read_bytes()
            with mock.patch.dict(
                "os.environ",
                {
                    "COURTZON_SKIP_QUIESCENCE": "1",
                    "COURTZON_EMERGENCY_RECOVERY": "1",
                    "COURTZON_ROLLBACK_FORCE": "1",
                },
                clear=False,
            ), contextlib.redirect_stderr(io.StringIO()) as err, contextlib.redirect_stdout(io.StringIO()):
                rc = rollback.main(
                    [
                        "--project",
                        args.project,
                        "--state-dir",
                        str(tmp),
                        "--manifest",
                        str(manifest_path),
                        "restore",
                        "--compose-file",
                        args.compose_file,
                        "--compose-project",
                        PROJECT,
                        "--override-file",
                        str(tmp / "override.yml"),
                        "--evidence-dir",
                        str(tmp / "evidence"),
                        "--apply",
                    ]
                )
            self.assertEqual(rc, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertIn("quiescence", err.getvalue().lower())
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            self.assertFalse((tmp / "quiescence").exists())
            with contextlib.redirect_stderr(io.StringIO()) as err2, contextlib.redirect_stdout(io.StringIO()):
                rc2 = rollback.main(
                    [
                        "--state-dir",
                        str(tmp),
                        "recover",
                        "--acquisition-id",
                        "acq-" + "a" * 32,
                        "--confirm",
                        rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                    ]
                )
            self.assertEqual(rc2, rollback.EXIT_INVALID_OR_UNEXPECTED)
            self.assertIn("error", err2.getvalue().lower())
            self.assertFalse((tmp / "override.yml").exists())

    def test_phase1_status_select_and_restore_dry_run_do_not_load_production_adapter(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_before = json.dumps(manifest_v2(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_before)
            status_path = tmp / "status.json"
            with mock.patch.object(
                rollback,
                "_load_verified_production_quiescence_adapters",
                side_effect=AssertionError("read-only command must not load adapter"),
            ), mock.patch.object(
                rollback, "assert_host_prune_safe", return_value={"safe": True}
            ), mock.patch.object(
                rollback, "require_valid_coolify_config", return_value=valid_config(5)
            ), mock.patch.object(
                rollback, "require_valid_capacity", return_value={}
            ), mock.patch.object(
                rollback,
                "evaluate_manifest_entry",
                return_value={"verified": True, "errors": [], "error_items": []},
            ), mock.patch.object(
                rollback, "write_json_atomic", side_effect=AssertionError("unexpected write")
            ), contextlib.redirect_stdout(io.StringIO()):
                sel_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    manifest=str(manifest_path),
                    status=None,
                    host_prune_cron=str(tmp / "cron"),
                    role="previous",
                    deployment_id=None,
                )
                self.assertEqual(rollback.cmd_select(sel_args), 0)
                status_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    manifest=str(manifest_path),
                    status=str(status_path),
                    host_prune_cron=str(tmp / "cron"),
                    check=False,
                )
                self.assertEqual(
                    rollback.cmd_status(status_args),
                    rollback.EXIT_DEGRADED_PERSISTED,
                )
                parser = rollback.build_parser()
                parsed = parser.parse_args(
                    [
                        "--state-dir",
                        str(tmp),
                        "--manifest",
                        str(manifest_path),
                        "status-refresh",
                    ]
                )
                self.assertEqual(parsed.command, "status-refresh")
            self.assertEqual(manifest_path.read_bytes(), manifest_before)
            self.assertFalse((tmp / "quiescence").exists())
            self.assertFalse(status_path.exists())

class Phase2TargetAwareCompatibilityTests(unittest.TestCase):
    """Gate 3E Phase 2 target-aware adapter compatibility and recovery tests."""

    def _load_adapter_module(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        spec = importlib.util.spec_from_file_location(
            f"phase2_adapter_{time.time_ns()}", adapter_path
        )
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module._ROLLBACK_MODULE = rollback
        return module

    def _row(
        self,
        mod,
        cid,
        name,
        config_image,
        image_id,
        *,
        status="running",
        running=True,
        paused=False,
        restarting=False,
        restart_policy="unless-stopped",
        restart_count=0,
        started_at="2026-12-19T00:00:00Z",
        health="healthy",
    ):
        return {
            "id": cid,
            "name": name,
            "config_image": config_image,
            "image_id": image_id,
            "status": status,
            "running": running,
            "paused": paused,
            "restarting": restarting,
            "restart_policy": restart_policy,
            "restart_count": restart_count,
            "started_at": started_at,
            "health": health,
        }

    @contextlib.contextmanager
    def _adapter_env(self, tmp: Path, *, manifest_builder=manifest_v1, entries=None):
        mod = self._load_adapter_module()
        entries = entries if entries is not None else manifest_entries()
        manifest_bytes = (
            json.dumps(manifest_builder(entries), indent=2, sort_keys=True) + "\n"
        ).encode("utf-8")
        manifest_path = tmp / "manifest.json"
        manifest_path.write_bytes(manifest_bytes)
        host = {
            "hostname": mod.EXPECTED_HOSTNAME,
            "boot_id": "boot-phase2-1",
            "machine_id": mod.EXPECTED_MACHINE_ID,
        }
        state = {
            "host": copy.deepcopy(host),
            "containers": {},
            "services": {},
            "supporting": {},
            "images": {},
            "network_volume": {},
            "extra_rows": [],
            "control": None,
            "gate_error": None,
            "calls": [],
        }
        current = entries[0]
        for entry in entries:
            for svc in ("frontend", "backend"):
                item = entry["services"][svc]
                state["images"][item["source_ref"]] = item["image_id"]
                state["images"][item["retained_ref"]] = item["image_id"]
        for idx, svc in enumerate(("frontend", "backend", "mysql", "redis")):
            cid = hashlib.sha256(f"baseline-{svc}".encode()).hexdigest()[:64]
            state["services"][svc] = cid
            if svc in ("frontend", "backend"):
                config_image = current["services"][svc]["source_ref"]
                image_id = current["services"][svc]["image_id"]
                name = f"{PROJECT}-{svc}-1"
            elif svc == "mysql":
                config_image = "mysql:8.0"
                image_id = "sha256:" + hashlib.sha256(b"mysql-image").hexdigest()
                name = f"{PROJECT}-mysql-1"
                state["network_volume"][cid] = 'default|[{"Type":"volume","Name":"courtzon-mysql"}]'
            else:
                config_image = "redis:7"
                image_id = "sha256:" + hashlib.sha256(b"redis-image").hexdigest()
                name = f"{PROJECT}-redis-1"
                state["network_volume"][cid] = 'default|[{"Type":"volume","Name":"courtzon-redis"}]'
            state["containers"][cid] = self._row(
                mod, cid, name, config_image, image_id
            )
        for idx, name in enumerate(mod.SUPPORTING_CONTAINERS):
            cid = hashlib.sha256(f"support-{name}".encode()).hexdigest()[:64]
            state["supporting"][name] = cid
            config_image = f"docker.io/example/{name}:1"
            image_id = "sha256:" + hashlib.sha256(f"img-{name}".encode()).hexdigest()
            state["containers"][cid] = self._row(
                mod, cid, name, config_image, image_id, restart_policy="always"
            )
        coolify_id = mod.EXPECTED_COOLIFY_CONTAINER_ID
        state["containers"][coolify_id] = self._row(
            mod,
            coolify_id,
            mod.EXPECTED_COOLIFY_CONTAINER_NAME,
            mod.EXPECTED_COOLIFY_IMAGE_REF,
            mod.EXPECTED_COOLIFY_IMAGE_ID,
            restart_policy=mod.ORIGINAL_COOLIFY_RESTART_POLICY,
        )

        def fake_docker(args, timeout=30, check=True):
            state["calls"].append(list(args))
            def ok(stdout="", rc=0, stderr=""):
                return subprocess.CompletedProcess(
                    ["/usr/bin/docker", *args], rc, stdout, stderr
                )

            if not isinstance(args, list) or not args:
                raise AssertionError("invalid synthetic docker call")
            if args[0] == "version":
                return ok("27.0.0\n")
            if args[0] == "image" and len(args) >= 5 and args[1] == "inspect" and args[3] == "{{.Id}}":
                ref = args[4]
                if ref in state["images"]:
                    return ok(state["images"][ref] + "\n")
                return ok("", 1, "missing image")
            if args[0] == "ps":
                if any("com.docker.compose.project=" in a for a in args):
                    lines = []
                    for svc, cid in state["services"].items():
                        row = state["containers"][cid]
                        lines.append(f"{cid}|{svc}|{row['name']}")
                    lines.extend(state["extra_rows"])
                    return ok("\n".join(lines) + ("\n" if lines else ""))
                for arg in args:
                    if arg.startswith("label=com.docker.compose.service="):
                        svc = arg.split("=", 1)[1]
                        if svc in state["services"]:
                            return ok(state["services"][svc] + "\n")
                        return ok("")
                return ok("")
            if args[0] == "inspect":
                fmt = args[2] if len(args) > 2 else ""
                target = args[-1]
                if "HostConfig.NetworkMode" in fmt:
                    if target not in state["network_volume"]:
                        return ok("", 1, "missing network/volume target")
                    return ok(state["network_volume"][target] + "\n")
                row = state["containers"].get(target)
                if row is None:
                    for item in state["containers"].values():
                        if item["name"] == target:
                            row = item
                            break
                if row is None:
                    return ok("", 1, "no such container")
                out = "|".join(
                    [
                        row["id"],
                        "/" + row["name"],
                        row["config_image"],
                        row["image_id"],
                        row["status"],
                        str(row["running"]).lower(),
                        str(row["paused"]).lower(),
                        str(row["restarting"]).lower(),
                        row["restart_policy"],
                        str(row["restart_count"]),
                        row["started_at"],
                        row["health"],
                    ]
                )
                return ok(out + "\n")
            return ok("", 1, "unsupported synthetic docker command")

        root_file = SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1)
        root_dir = SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2)
        real_lstat = Path.lstat

        def synth_stat(st, mode, nlink=1):
            return SimpleNamespace(
                st_mode=mode,
                st_uid=0,
                st_gid=0,
                st_nlink=nlink,
                st_dev=getattr(st, "st_dev", 1),
                st_ino=getattr(st, "st_ino", 1),
                st_size=getattr(st, "st_size", 0),
                st_mtime_ns=getattr(st, "st_mtime_ns", 0),
                st_atime_ns=getattr(st, "st_atime_ns", 0),
            )

        def trusted_lstat(path):
            p = Path(path)
            if p == manifest_path:
                return synth_stat(real_lstat(p), 0o100644, 1)
            try:
                real = real_lstat(p)
            except OSError:
                return root_dir
            if Path(path).is_dir():
                return root_dir
            return synth_stat(real, 0o100644, 1)

        def safe_fstat(fd):
            return synth_stat(os.fstat(fd), 0o100644, 1)

        stack = contextlib.ExitStack()
        try:
            mod.MANIFEST_PATH = manifest_path
            mod.STATE_DIR = tmp / "quiescence"
            mod.GATES_DIR = mod.STATE_DIR / "gates"
            mod.EVIDENCE_DIR = mod.STATE_DIR / "evidence"
            mod.CONTROL_PATH = mod.STATE_DIR / "control.json"
            mod._require_root = lambda: None
            mod._docker_cli_available = lambda: True
            mod._read_host_identity = lambda: copy.deepcopy(state["host"])
            mod._rollback = lambda: rollback
            mod._docker = fake_docker
            mod._validate_fixed_path = lambda path, **kwargs: Path(path)
            mod._trusted_lstat = trusted_lstat
            mod._safe_fstat = safe_fstat
            mod._load_control_metadata_optional = lambda: copy.deepcopy(state.get("control"))
            mod._verify_all_gates_original = lambda: (
                (_ for _ in ()).throw(mod.AdapterError(str(state["gate_error"])))
                if state.get("gate_error")
                else None
            )
            mod._verify_gates_gated = lambda meta=None: None
            mod._verify_gate_original_file = lambda path: {
                "original_path": path,
                "sha256": mod.EXPECTED_GATES[path]["sha256"],
                "size": mod.EXPECTED_GATES[path]["size"],
                "mode": mod.EXPECTED_GATES[path]["mode"],
                "uid": mod.EXPECTED_GATES[path]["uid"],
                "gid": mod.EXPECTED_GATES[path]["gid"],
                "atime_ns": 1,
                "mtime_ns": mod.EXPECTED_GATES[path]["mtime_ns"],
            }
            mod._scan_cron_cleanup_matches = lambda allow_original_expected=False: []
            mod._scan_systemd_cleanup_units = lambda: []
            mod._host_cleanup_processes = lambda: []
            mod._host_upgrade_processes = lambda: []
            env = SimpleNamespace(
                mod=mod,
                tmp=tmp,
                entries=entries,
                manifest_path=manifest_path,
                manifest_bytes=manifest_bytes,
                state=state,
                stack=stack,
            )

            def make_context(
                role="previous",
                *,
                deployment_id=None,
                commit=None,
                project=PROJECT,
                manifest_sha=None,
                protected_images=None,
                expected_host_gates=None,
                marker=2,
                entry=None,
            ):
                selected = entry or next((e for e in entries if e["role"] == role), entries[0])
                protected = protected_images or {
                    svc: {
                        "ref": selected["services"][svc]["retained_ref"],
                        "image_id": selected["services"][svc]["image_id"],
                    }
                    for svc in ("frontend", "backend")
                }
                return rollback.make_quiescence_context(
                    project=project,
                    role=role,
                    deployment_id=(
                        deployment_id
                        if deployment_id is not None
                        else selected["deployment_id"]
                    ),
                    commit=commit or selected["commit"],
                    manifest_sha256=manifest_sha
                    or hashlib.sha256(manifest_bytes).hexdigest(),
                    protected_images=protected,
                    expected_host_gates=expected_host_gates,
                    target_aware_contract_version=marker,
                )

            def raw_context(role="previous", **overrides):
                selected = entries[1]
                data = {
                    "project": PROJECT,
                    "role": role,
                    "deployment_id": selected["deployment_id"],
                    "commit": selected["commit"],
                    "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
                    "protected_images": {
                        svc: {
                            "ref": selected["services"][svc]["retained_ref"],
                            "image_id": selected["services"][svc]["image_id"],
                        }
                        for svc in ("frontend", "backend")
                    },
                    "expected_host_gates": list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
                    "target_aware_contract_version": 2,
                }
                data.update(overrides)
                return data

            default_acquisition_id = "acq-" + "a" * 32

            def default_owner():
                return {
                    "role": "rollback_helper",
                    "identity": "rollback-helper:phase2",
                    "instance_id": "instance-phase2",
                    "pid": 1234,
                    "uid": 0,
                    "process_start": "start:1",
                    "boot_id": state["host"]["boot_id"],
                }

            def preflight(context, host_identity=None):
                adapter = mod.ProductionHostControlAdapter()
                ctx = copy.deepcopy(context)
                if not isinstance(ctx.get("quiescence"), dict):
                    ctx["quiescence"] = {
                        "owner": default_owner(),
                        "host_identity": copy.deepcopy(state["host"]),
                        "acquisition_id": default_acquisition_id,
                        "action": "preflight_target",
                    }
                return adapter.preflight_target(
                    ctx,
                    copy.deepcopy(state["host"]) if host_identity is None else host_identity,
                )

            def attach_descriptor(context, descriptor):
                return rollback._normalize_quiescence_context({
                    "project": context["project"],
                    "role": context["role"],
                    "deployment_id": context["deployment_id"],
                    "commit": context["commit"],
                    "manifest_sha256": context["manifest_sha256"],
                    "protected_images": context["protected_images"],
                    "expected_host_gates": context["expected_host_gates"],
                    "target_descriptor": descriptor,
                    "target_aware_contract_version": 2,
                })

            def augment(context):
                augmented = copy.deepcopy(context)
                owner = {
                    "role": "rollback_helper",
                    "identity": "rollback-helper:phase2",
                    "instance_id": "instance-phase2",
                    "pid": 1234,
                    "uid": 0,
                    "process_start": "start:1",
                    "boot_id": state["host"]["boot_id"],
                }
                augmented["quiescence"] = {
                    "owner": owner,
                    "host_identity": copy.deepcopy(state["host"]),
                    "acquisition_id": "acq-" + "a" * 32,
                    "action": "phase2-test",
                }
                return augmented

            def control_for(context_aug, descriptor):
                q = context_aug["quiescence"]
                return {
                    "schema_version": 1,
                    "acquisition_id": q["acquisition_id"],
                    "owner": copy.deepcopy(q["owner"]),
                    "host_identity": copy.deepcopy(q["host_identity"]),
                    "target": copy.deepcopy(descriptor),
                    "protected_invariants_before": copy.deepcopy(
                        descriptor["protected_fleet_invariants"]
                    ),
                    "baseline": {
                        "inventory": {"inventory_hash": "f" * 64},
                        "fleet": copy.deepcopy(
                            descriptor["protected_fleet_invariants"]["application_baseline"]
                        ),
                        "supporting": copy.deepcopy(
                            descriptor["protected_fleet_invariants"]["supporting_controls"]
                        ),
                        "protected_images": {},
                        "manifest_sha256": descriptor["manifest_sha256"],
                    },
                    "drain": {
                        "drained": True,
                        "pending": [],
                        "timeout_occurred": False,
                        "completed_at": "2026-12-19T00:00:00Z",
                    },
                    "docker_ops": {"quiet_period_seconds": 3},
                }

            def mutate_to_target(descriptor, *, only=None):
                protected = descriptor["selected_target"]["protected_images"]
                for idx, svc in enumerate(("frontend", "backend")):
                    if only is not None and svc not in only:
                        continue
                    old_cid = state["services"][svc]
                    old_row = state["containers"][old_cid]
                    new_cid = hashlib.sha256(
                        f"target-{svc}-{time.time_ns()}-{idx}".encode()
                    ).hexdigest()[:64]
                    new_row = copy.deepcopy(old_row)
                    new_row.update(
                        {
                            "id": new_cid,
                            "name": f"{PROJECT}-{svc}-target",
                            "config_image": protected[svc]["ref"],
                            "image_id": protected[svc]["image_id"],
                            "status": "running",
                            "running": True,
                            "paused": False,
                            "restarting": False,
                            "health": "healthy",
                            "started_at": "2026-12-19T00:00:05Z",
                        }
                    )
                    state["containers"][new_cid] = new_row
                    state["services"][svc] = new_cid

            def set_coolify(status="exited", running=False, health="unhealthy", restart_policy="no"):
                row = state["containers"][coolify_id]
                row["status"] = status
                row["running"] = running
                row["health"] = health
                row["restart_policy"] = restart_policy

            def supplied_for(descriptor):
                protected = descriptor["selected_target"]["protected_images"]
                protected_supplied = {
                    svc: {
                        "ref": protected[svc]["ref"],
                        "image_id": protected[svc]["image_id"],
                        "observed_image_id": protected[svc]["image_id"],
                    }
                    for svc in ("frontend", "backend")
                }
                container_states = {}
                for svc in ("frontend", "backend"):
                    row = state["containers"][state["services"][svc]]
                    container_states[svc] = {
                        "running": True,
                        "status": "running",
                        "healthy": row["health"] == "healthy",
                        "image_id": row["image_id"],
                        "config_image": row["config_image"],
                    }
                return protected_supplied, container_states

            env.make_context = make_context
            env.raw_context = raw_context
            env.preflight = preflight
            env.attach_descriptor = attach_descriptor
            env.augment = augment
            env.control_for = control_for
            env.mutate_to_target = mutate_to_target
            env.set_coolify = set_coolify
            env.supplied_for = supplied_for
            env.coolify_id = coolify_id
            yield env
        finally:
            stack.close()

    def _assert_no_mutating_adapter_docker_calls(self, env):
        for call in env.state["calls"]:
            if not call:
                continue
            self.assertNotIn(
                call[0],
                ("stop", "start", "update", "rm", "rmi", "run", "exec", "compose"),
                f"mutating Docker call observed: {call}",
            )
            if call[0] == "image" and len(call) > 1:
                self.assertEqual(call[1], "inspect", f"mutating image call observed: {call}")

    # ------------------------------------------------------------------
    # Target-aware preflight/descriptor contract
    # ------------------------------------------------------------------

    def test_phase2_current_previous_previous2_target_preflight_compatibility(self):
        for role in ("current", "previous", "previous_2"):
            with self.subTest(role=role), tempfile.TemporaryDirectory() as td:
                with self._adapter_env(Path(td)) as env:
                    context = env.make_context(role)
                    descriptor = env.preflight(context)
                    self.assertEqual(descriptor["contract_version"], 2)
                    self.assertEqual(descriptor["project"], PROJECT)
                    selected = descriptor["selected_target"]
                    entry = next(e for e in env.entries if e["role"] == role)
                    self.assertEqual(selected["role"], role)
                    self.assertEqual(selected["deployment_id"], entry["deployment_id"])
                    self.assertEqual(selected["commit"], entry["commit"])
                    self.assertEqual(
                        descriptor["cleanup_gate_set"]["paths"],
                        list(env.mod.EXPECTED_GATE_PATHS),
                    )
                    self.assertEqual(len(descriptor["cleanup_gate_set"]["paths"]), 3)
                    for svc in ("frontend", "backend"):
                        self.assertEqual(
                            selected["source_images"][svc],
                            {
                                "source_ref": entry["services"][svc]["source_ref"],
                                "image_id": entry["services"][svc]["image_id"],
                            },
                        )
                        self.assertEqual(
                            selected["protected_images"][svc],
                            {
                                "ref": entry["services"][svc]["retained_ref"],
                                "image_id": entry["services"][svc]["image_id"],
                            },
                        )
                        transition = selected["expected_transition"][svc]
                        self.assertEqual(transition["to_config_image"], entry["services"][svc]["retained_ref"])
                        self.assertEqual(transition["to_image_id"], entry["services"][svc]["image_id"])
                        self.assertEqual(transition["role"], role)
                    self.assertEqual(
                        rollback.validate_sealed_target_descriptor(descriptor), descriptor
                    )
                    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
                    self.assertEqual(
                        baseline["frontend"]["config_image"],
                        entry["services"]["frontend"]["source_ref"]
                        if role == "current"
                        else env.entries[0]["services"]["frontend"]["source_ref"],
                    )
                    self.assertIn("mysql", descriptor["protected_fleet_invariants"])
                    self.assertIn("redis", descriptor["protected_fleet_invariants"])
                    self.assertIn(
                        "supporting_controls",
                        descriptor["protected_fleet_invariants"],
                    )
                    self.assertIn(
                        "coolify_control_plane",
                        descriptor["protected_fleet_invariants"],
                    )
                    # Deterministic canonical descriptor across repeated preflight.
                    self.assertEqual(env.preflight(context), descriptor)
                    self._assert_no_mutating_adapter_docker_calls(env)

    def test_phase2_manifest_v1_and_v2_preflight_compatibility(self):
        for label, builder in (("v1", manifest_v1), ("v2", manifest_v2)):
            with self.subTest(schema=label), tempfile.TemporaryDirectory() as td:
                with self._adapter_env(Path(td), manifest_builder=builder) as env:
                    context = env.make_context("previous")
                    descriptor = env.preflight(context)
                    self.assertEqual(
                        descriptor["manifest_schema_version"], 1 if label == "v1" else 2
                    )
                    self.assertEqual(
                        descriptor["manifest_sha256"],
                        hashlib.sha256(env.manifest_bytes).hexdigest(),
                    )

    def test_phase2_unsupported_role_rejected_without_state_or_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                context = env.raw_context(role="latest")
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("unsupported rollback target role", str(cm.exception).lower())
                self.assertEqual(env.state["calls"], [])
                self.assertFalse((tmp / "quiescence").exists())

    def test_phase2_arbitrary_deployment_id_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous", deployment_id=99999)
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("deployment_id mismatch", str(cm.exception).lower())

    def test_phase2_target_image_reference_and_protected_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                other = env.entries[2]
                bad_protected = {
                    svc: {
                        "ref": other["services"][svc]["retained_ref"],
                        "image_id": other["services"][svc]["image_id"],
                    }
                    for svc in ("frontend", "backend")
                }
                context = env.make_context("previous", protected_images=bad_protected)
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("protected image", str(cm.exception).lower())

    def test_phase2_image_id_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                ref = env.entries[1]["services"]["backend"]["retained_ref"]
                env.state["images"][ref] = "sha256:" + "0" * 64
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("retained image id mismatch", str(cm.exception).lower())

    def test_phase2_manifest_hash_change_before_acquisition_and_after_preflight(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                env.manifest_path.write_text(
                    json.dumps(manifest_v1(env.entries), indent=0), encoding="utf-8"
                )
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("manifest", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.manifest_path.write_text(
                    json.dumps(manifest_v1(env.entries), indent=0), encoding="utf-8"
                )
                with self.assertRaises(env.mod.AdapterError):
                    env.mod._context_target(attached)

    def test_phase2_host_and_project_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                wrong_host = copy.deepcopy(env.state["host"])
                wrong_host["hostname"] = "wrong-host.example"
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context, host_identity=wrong_host)
                self.assertIn("host", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous", project="other_project")
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("project", str(cm.exception).lower())

    def test_phase2_missing_protected_service_and_supporting_change_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                del env.state["services"]["mysql"]
                context = env.make_context("previous")
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("inventory", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                env.set_coolify("exited", False, "unhealthy", "no")
                support_cid = env.state["supporting"]["coolify-db"]
                env.state["containers"][support_cid]["image_id"] = "sha256:" + "9" * 64
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                protected, containers = env.supplied_for(descriptor)
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_post_rollback(
                        attached,
                        protected_images=protected,
                        container_states=containers,
                    )
                self.assertIn("supporting", str(cm.exception).lower())

    def test_phase2_expected_frontend_backend_transition_post_verify_success(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                env.set_coolify("exited", False, "unhealthy", "no")
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                evidence = verifier.verify_post_rollback(
                    attached,
                    protected_images=protected,
                    container_states=containers,
                )
                self.assertEqual(evidence["evidence_type"], "court_post_rollback_verification")
                self.assertEqual(
                    evidence["target"]["selected_target"]["role"], "previous"
                )
                self.assertEqual(
                    evidence["expected_transition_verification"]["transition_mode"],
                    "expected_transition",
                )
                self.assertTrue(
                    evidence["expected_transition_verification"][
                        "protected_service_invariants_verified"
                    ]
                )
                self.assertTrue(
                    evidence["stage3_verification"][
                        "expected_application_fleet_transition"
                    ]
                )

    def test_phase2_unexpected_frontend_backend_image_and_additional_container_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                frontend_cid = env.state["services"]["frontend"]
                env.state["containers"][frontend_cid]["image_id"] = "sha256:" + "8" * 64
                env.set_coolify("exited", False, "unhealthy", "no")
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_post_rollback(
                        attached, protected_images=protected, container_states=containers
                    )
                self.assertIn("expected target transition", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                env.state["extra_rows"].append(
                    hashlib.sha256(b"spare").hexdigest()[:64] + "|spare|spare-1"
                )
                context = env.make_context("previous")
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("unexpected additional", str(cm.exception).lower())

    def test_phase2_gate_set_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context(
                    "previous",
                    expected_host_gates=list(
                        rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES[:2]
                    ),
                )
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("gate set", str(cm.exception).lower())

    def test_phase2_failure_before_acquisition_state_persistence_leaves_no_state(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                context = env.make_context("previous", deployment_id=99999)
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(
                    store,
                    env.mod.ProductionHostControlAdapter(),
                    FakeQuiescenceVerifier(),
                )
                with self.assertRaises(rollback.QuiescenceError) as cm:
                    manager.acquire(context)
                self.assertIn("target preflight", str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence").exists())
                self.assertFalse(store.state_path.exists())
                self._assert_no_mutating_adapter_docker_calls(env)
                self.assertEqual(env.manifest_path.read_bytes(), env.manifest_bytes)

    def test_phase2_target_descriptor_tamper_and_caller_descriptor_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                tampered = copy.deepcopy(descriptor)
                tampered["selected_target"]["role"] = "previous_2"
                with self.assertRaises(rollback.QuiescenceConfigError):
                    rollback.validate_sealed_target_descriptor(tampered)
                with self.assertRaises(rollback.QuiescenceConfigError):
                    env.attach_descriptor(context, tampered)
                preflight_with_descriptor = dict(context)
                preflight_with_descriptor["target_descriptor"] = descriptor
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(preflight_with_descriptor)
                self.assertIn("caller-supplied", str(cm.exception).lower())

    # ------------------------------------------------------------------
    # Recovery / HELD / evidence / loader / regression
    # ------------------------------------------------------------------

    def _restore_fixture(self, tmp: Path, *, apply=True, wait_seconds=0):
        entries = manifest_entries()
        manifest_path = tmp / "manifest.json"
        manifest_path.write_text(
            json.dumps(manifest_v1(entries), indent=2, sort_keys=True), encoding="utf-8"
        )
        compose_file = tmp / "compose.yml"
        compose_file.write_text("services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8")
        configured = "\n".join(
            [
                entries[1]["services"]["frontend"]["retained_ref"],
                entries[1]["services"]["backend"]["retained_ref"],
            ]
        )
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            host_prune_cron=str(tmp / "cron"),
            role="previous",
            deployment_id=None,
            compose_project=PROJECT,
            compose_file=str(compose_file),
            override_file=str(tmp / "override.yml"),
            evidence_dir=str(tmp / "evidence"),
            apply=apply,
            wait_seconds=wait_seconds,
        )
        return args, entries, manifest_path, configured

    def _patch_adapters(self, stack, *, adapter=None, verifier=None):
        adapter = adapter if adapter is not None else FakeQuiescenceControlAdapter()
        verifier = verifier if verifier is not None else FakeQuiescenceVerifier()
        stack.enter_context(
            mock.patch.object(
                rollback, "get_active_quiescence_control_adapter", return_value=adapter
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "get_active_quiescence_verifier", return_value=verifier)
        )
        return adapter, verifier

    def _install_runtime(
        self,
        stack,
        entries,
        configured,
        *,
        config_rc=0,
        up_rc=0,
        states_after=None,
        revalidate_fn=None,
        inspect_image_fn=None,
    ):
        target_entry = entries[1]
        healthy = {
            "frontend": [
                {
                    "container_id": "frontend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": target_entry["services"]["frontend"]["image_id"],
                    "config_image": target_entry["services"]["frontend"]["retained_ref"],
                }
            ],
            "backend": [
                {
                    "container_id": "backend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": target_entry["services"]["backend"]["image_id"],
                    "config_image": target_entry["services"]["backend"]["retained_ref"],
                }
            ],
        }
        if states_after is None:
            states_after = healthy
        capture_calls = []
        states_calls = []

        def fake_capture(command, **kwargs):
            capture_calls.append(list(command))
            if "config" in command:
                if config_rc != 0:
                    return subprocess.CompletedProcess(command, config_rc, "", "config failed")
                return subprocess.CompletedProcess(command, 0, configured + "\n", "")
            if "up" in command:
                if up_rc != 0:
                    return subprocess.CompletedProcess(command, up_rc, "", "up failed")
                return subprocess.CompletedProcess(command, 0, "compose-up-ok\n", "")
            raise AssertionError(command)

        def fake_states(compose_project):
            states_calls.append(compose_project)
            if len(states_calls) == 1:
                return {"frontend": [], "backend": []}
            return copy.deepcopy(states_after)

        def fake_check(command, what, **kwargs):
            if command[:2] == ["exec", "backend-cid"] and command[-1] == "/app/git-commit.txt":
                return subprocess.CompletedProcess(command, 0, target_entry["commit"] + "\n", "")
            raise AssertionError(command)

        stack.enter_context(
            mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True})
        )
        stack.enter_context(
            mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5))
        )
        stack.enter_context(mock.patch.object(rollback, "require_valid_capacity", return_value={}))
        stack.enter_context(
            mock.patch.object(
                rollback,
                "evaluate_manifest_entry",
                return_value={"verified": True, "errors": [], "error_items": []},
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "revalidate_restore_target",
                side_effect=revalidate_fn
                if revalidate_fn is not None
                else (lambda *a, **k: target_entry),
            )
        )
        stack.enter_context(
            mock.patch.object(rollback, "collect_compose_container_states", side_effect=fake_states)
        )
        stack.enter_context(
            mock.patch.object(rollback, "docker_capture", side_effect=fake_capture)
        )
        stack.enter_context(mock.patch.object(rollback, "docker_check", side_effect=fake_check))
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_backend_node_health",
                return_value={
                    "live": {"status": 200, "body": '{"status":"ok"}'},
                    "version": {"status": 404, "body": ""},
                },
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_frontend_http_check",
                return_value={"http_status": 200, "index_html_sha256": INDEX_HASH},
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "inspect_image",
                side_effect=inspect_image_fn or make_inspect_image(),
            )
        )
        return {
            "target_entry": target_entry,
            "capture_calls": capture_calls,
            "states_calls": states_calls,
        }

    def test_phase2_acquisition_interruption_after_target_preflight_preserves_recovery(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                base_context = env.make_context("previous")
                descriptor = env.preflight(base_context)
                adapter = FakeQuiescenceControlAdapter()
                adapter.host_identity_value = copy.deepcopy(env.state["host"])

                def preflight_bound(context, host_identity):
                    bound = copy.deepcopy(descriptor)
                    q = context.get("quiescence") or {}
                    bound["acquisition_id"] = q.get("acquisition_id")
                    bound.pop("evidence_hash", None)
                    return rollback.seal_quiescence_evidence(bound)

                adapter.preflight_target = preflight_bound
                adapter.fail["prevent_new_cleanup_admission"] = RuntimeError("interrupted acquisition")
                store = rollback.QuiescenceStateStore(tmp / "quiescence", lock_timeout=0.2, poll=0.01)
                manager = rollback.QuiescenceManager(
                    store, adapter, FakeQuiescenceVerifier()
                )
                with self.assertRaises(rollback.QuiescenceError):
                    manager.acquire(base_context)
                state = store.load_state()
                self.assertIn(
                    state["state"],
                    (rollback.QUIESCENCE_STATE_FAILED, rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED),
                )
                self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
                self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertIsNone(state.get("release", {}).get("result"))

    def test_phase2_recovery_project_binding_after_valid_target_aware_acquisition(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                base_context = env.make_context("previous")
                descriptor = env.preflight(base_context)
                adapter = FakeQuiescenceControlAdapter()
                adapter.host_identity_value = copy.deepcopy(env.state["host"])

                def preflight_bound(context, host_identity):
                    bound = copy.deepcopy(descriptor)
                    q = context.get("quiescence") or {}
                    bound["acquisition_id"] = q.get("acquisition_id")
                    bound.pop("evidence_hash", None)
                    return rollback.seal_quiescence_evidence(bound)

                adapter.preflight_target = preflight_bound
                verifier = FakeQuiescenceVerifier()
                store = rollback.QuiescenceStateStore(tmp / "quiescence", lock_timeout=0.2, poll=0.01)
                manager = rollback.QuiescenceManager(store, adapter, verifier)
                lease = manager.acquire(base_context)
                self.assertEqual(
                    lease["context"]["target_descriptor"]["contract_version"], 2
                )
                self.assertEqual(
                    store.load_state()["context"]["target_descriptor"],
                    lease["context"]["target_descriptor"],
                )
                manager._release_owner_lock_handle()  # simulate crashed HELD state
                recovery_adapter = FakeQuiescenceControlAdapter()
                recovery_adapter.host_identity_value = copy.deepcopy(env.state["host"])
                recovery_verifier = FakeQuiescenceVerifier()
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(
                        stack, adapter=recovery_adapter, verifier=recovery_verifier
                    )
                    with contextlib.redirect_stdout(io.StringIO()) as out:
                        rc = rollback.cmd_recover(
                            SimpleNamespace(
                                project=PROJECT,
                                state_dir=str(tmp),
                                acquisition_id=lease["acquisition_id"],
                                confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                            )
                        )
                self.assertEqual(rc, rollback.EXIT_HEALTHY)
                payload = json.loads(out.getvalue())
                self.assertEqual(payload["project"], PROJECT)
                self.assertEqual(payload["state"], rollback.QUIESCENCE_STATE_IDLE)
                state = store.load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertEqual(state["release"]["project"], PROJECT)
                self.assertEqual(state["release"]["result"], "EXPLICIT_RECOVERY_RELEASED")

    def test_phase2_recovery_project_and_host_mismatch_rejected_before_release(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            lease = manager.acquire(context)
            manager.mark_recovery_required(lease, "phase2-test")
            state_file = tmp / "quiescence" / "state.json"
            before = state_file.read_bytes()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with self.assertRaises(rollback.QuiescenceOwnershipError):
                    rollback.cmd_recover(
                        SimpleNamespace(
                            project="other_project",
                            state_dir=str(tmp),
                            acquisition_id=lease["acquisition_id"],
                            confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                        )
                    )
            self.assertEqual(state_file.read_bytes(), before)
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            lease = manager.acquire(context)
            manager.mark_recovery_required(lease, "phase2-host")
            adapter.fail["release_cleanup_gates"] = rollback.QuiescenceOwnershipError(
                "current host identity differs from acquisition host identity"
            )
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with self.assertRaises(rollback.QuiescenceError):
                    rollback.cmd_recover(
                        SimpleNamespace(
                            project=PROJECT,
                            state_dir=str(tmp),
                            acquisition_id=lease["acquisition_id"],
                            confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                        )
                    )
            state = store.load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertNotEqual(
                (state.get("release") or {}).get("result"), "EXPLICIT_RECOVERY_RELEASED"
            )

    def test_phase2_recovery_idempotence_available_and_adapter_unavailable(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
            lease = manager.acquire(context)
            manager.mark_recovery_required(lease, "phase2-idempotent")
            acq_id = lease["acquisition_id"]
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                acquisition_id=acq_id,
                confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
            )
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                with contextlib.redirect_stdout(io.StringIO()) as out1:
                    self.assertEqual(rollback.cmd_recover(args), rollback.EXIT_HEALTHY)
                state_bytes = (tmp / "quiescence" / "state.json").read_bytes()
                ensure_before = [n for n, _ in adapter.calls].count("ensure_available")
                releases_before = [n for n, _ in adapter.calls].count("release_cleanup_gates")
                with contextlib.redirect_stdout(io.StringIO()) as out2:
                    self.assertEqual(rollback.cmd_recover(args), rollback.EXIT_HEALTHY)
                payload2 = json.loads(out2.getvalue())
                self.assertEqual(payload2["project"], PROJECT)
                self.assertEqual(
                    payload2["recovery"]["recovery_result"], "ALREADY_RECOVERED_IDLE"
                )
                self.assertTrue(payload2["recovery"]["idempotent_noop"])
                self.assertEqual((tmp / "quiescence" / "state.json").read_bytes(), state_bytes)
                # Preservation choice for F-P1-04: availability check remains required.
                self.assertGreater(
                    [n for n, _ in adapter.calls].count("ensure_available"), ensure_before
                )
                self.assertEqual(
                    [n for n, _ in adapter.calls].count("release_cleanup_gates"),
                    releases_before,
                )
                with mock.patch.object(
                    rollback,
                    "get_active_quiescence_control_adapter",
                    return_value=rollback.UnavailableQuiescenceControlAdapter(),
                ), mock.patch.object(
                    rollback,
                    "get_active_quiescence_verifier",
                    return_value=rollback.UnavailableQuiescenceVerifier(),
                ):
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                        rollback.cmd_recover(args)
            self.assertEqual((tmp / "quiescence" / "state.json").read_bytes(), state_bytes)

    def test_phase2_held_loss_before_docker_verification_blocks_all_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, _entries, _manifest, _configured = self._restore_fixture(tmp)
            with mock.patch.object(
                rollback.QuiescenceManager,
                "verify_held_for_rollback",
                side_effect=rollback.QuiescenceStateStaleError("HELD lost before verification"),
            ), mock.patch.object(
                rollback, "helper_lock", side_effect=lambda *a, **k: contextlib.nullcontext()
            ):
                with contextlib.ExitStack() as stack:
                    self._patch_adapters(stack)
                    for name in (
                        "evaluate_manifest_entry",
                        "revalidate_restore_target",
                        "run_image_file",
                        "run_image_shell",
                        "docker_capture",
                        "collect_compose_container_states",
                        "write_text_atomic_safe",
                        "write_json_atomic",
                    ):
                        stack.enter_context(
                            mock.patch.object(
                                rollback,
                                name,
                                side_effect=AssertionError(
                                    f"forbidden side effect after HELD loss: {name}"
                                ),
                            )
                        )
                    stack.enter_context(
                        mock.patch.object(
                            rollback, "assert_host_prune_safe", return_value={"safe": True}
                        )
                    )
                    stack.enter_context(
                        mock.patch.object(
                            rollback, "require_valid_coolify_config", return_value=valid_config(5)
                        )
                    )
                    stack.enter_context(
                        mock.patch.object(rollback, "require_valid_capacity", return_value={})
                    )
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(args)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertFalse((tmp / "evidence").exists())
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase2_held_loss_before_override_blocks_override_and_docker(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}

            def fail_second(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] == 1:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost before override")

            revalidate_calls = []
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                runtime = self._install_runtime(
                    stack,
                    entries,
                    configured,
                    revalidate_fn=lambda *a, **k: revalidate_calls.append(k) or entries[1],
                )
                for name in ("run_image_file", "run_image_shell"):
                    stack.enter_context(
                        mock.patch.object(
                            rollback,
                            name,
                            side_effect=AssertionError(f"forbidden {name} after HELD loss"),
                        )
                    )
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager, "verify_held_for_rollback", new=fail_second
                    )
                )
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            self.assertFalse((tmp / "override.yml").exists())
            self.assertEqual(runtime["capture_calls"], [])
            self.assertEqual(runtime["states_calls"], [])
            self.assertEqual(revalidate_calls, [])
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["result"], "FAIL")
            self.assertEqual(ev["failure_phase"], "pre_destructive_held")
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase2_held_loss_before_compose_up_never_runs_verification_containers(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}
            revalidate_kwargs = []

            def fail_third(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] <= 2:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost before compose up")

            def fake_revalidate(*args, **kwargs):
                revalidate_kwargs.append(copy.deepcopy(kwargs))
                return entries[1]

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                runtime = self._install_runtime(
                    stack, entries, configured, revalidate_fn=fake_revalidate
                )
                for name in ("run_image_file", "run_image_shell"):
                    stack.enter_context(
                        mock.patch.object(
                            rollback,
                            name,
                            side_effect=AssertionError(f"forbidden {name} after HELD loss"),
                        )
                    )
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager, "verify_held_for_rollback", new=fail_third
                    )
                )
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            self.assertTrue((tmp / "override.yml").exists())
            self.assertTrue(any("config" in call for call in runtime["capture_calls"]))
            self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
            self.assertTrue(revalidate_kwargs)
            self.assertIs(revalidate_kwargs[-1].get("execute_image_checks"), False)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)

    def test_phase2_held_loss_after_compose_up_prevents_post_verify_and_release(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            original_verify = rollback.QuiescenceManager.verify_held_for_rollback
            count = {"value": 0}

            def fail_fourth(manager, lease, **kwargs):
                count["value"] += 1
                if count["value"] <= 3:
                    return original_verify(manager, lease, **kwargs)
                raise rollback.QuiescenceStateStaleError("HELD lost after compose up")

            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                runtime = self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(
                        rollback.QuiescenceManager, "verify_held_for_rollback", new=fail_fourth
                    )
                )
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
            self.assertNotIn("verify_post_rollback", [n for n, _ in verifier.calls])
            self.assertNotIn("release_cleanup_gates", [n for n, _ in adapter.calls])
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())

    def test_phase2_partial_replacement_protected_service_and_control_plane_failures(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor, only={"frontend"})
                env.set_coolify("exited", False, "unhealthy", "no")
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                with self.assertRaises(env.mod.AdapterError):
                    verifier.verify_post_rollback(
                        attached, protected_images=protected, container_states=containers
                    )
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                env.set_coolify("exited", False, "unhealthy", "no")
                old_mysql = env.state["services"]["mysql"]
                new_mysql = hashlib.sha256(b"replaced-mysql").hexdigest()[:64]
                new_row = copy.deepcopy(env.state["containers"][old_mysql])
                new_row["id"] = new_mysql
                env.state["containers"][new_mysql] = new_row
                env.state["services"]["mysql"] = new_mysql
                env.state["network_volume"][new_mysql] = env.state["network_volume"][old_mysql]
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_post_rollback(
                        attached, protected_images=protected, container_states=containers
                    )
                self.assertIn("protected service mysql", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                env.set_coolify("running", True, "healthy", env.mod.ORIGINAL_COOLIFY_RESTART_POLICY)
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_post_rollback(
                        attached, protected_images=protected, container_states=containers
                    )
                self.assertIn("coolify", str(cm.exception).lower())

    def test_phase2_release_verification_success_and_gate_restoration_failure(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.mutate_to_target(descriptor)
                env.set_coolify("running", True, "healthy", env.mod.ORIGINAL_COOLIFY_RESTART_POLICY)
                env.mod.EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
                archive = {
                    "acquisition_id": attached["quiescence"]["acquisition_id"],
                    "phase": "released",
                    "baseline": {
                        "protected_invariants_before": copy.deepcopy(
                            descriptor["protected_fleet_invariants"]
                        )
                    },
                    "protected_invariants_before": copy.deepcopy(
                        descriptor["protected_fleet_invariants"]
                    ),
                }
                archive_path = env.mod.EVIDENCE_DIR / f"stage3-control-{attached['quiescence']['acquisition_id']}.json"
                archive_path.write_text(json.dumps(archive), encoding="utf-8")
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                evidence = verifier.verify_release_complete(
                    attached, {"transition_mode": "expected_transition"}
                )
                self.assertEqual(evidence["evidence_type"], "court_quiescence_release_verification")
                self.assertEqual(
                    evidence["expected_fleet_transition_verification"]["transition_mode"],
                    "expected_transition",
                )
                self.assertTrue(
                    evidence["stage3_release_checks"][
                        "application_fleet_expected_transition"
                    ]
                )
                env.state["gate_error"] = "cleanup gate restoration verification failed"
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_release_complete(
                        attached, {"transition_mode": "expected_transition"}
                    )
                self.assertIn("cleanup gate restoration", str(cm.exception).lower())

    def test_phase2_cleanup_gate_restoration_failure_never_releases_quiescence(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            adapter.fail["release_cleanup_gates"] = RuntimeError("gate restore failed")
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack, adapter=adapter, verifier=verifier)
                self._install_runtime(stack, entries, configured)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertTrue(ev["post_restore_verified"])
            self.assertEqual(ev["result"], "FAIL")
            self.assertFalse((tmp / "evidence" / "last-restore.json").exists())

    def test_phase2_evidence_collision_preserves_prior_and_uses_unique_name(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            evidence_dir = tmp / "evidence"
            evidence_dir.mkdir(parents=True)
            prior = evidence_dir / "restore-20261219T120000Z-previous-1572.json"
            prior_bytes = b'{"prior":"must-survive"}\n'
            prior.write_bytes(prior_bytes)
            real_datetime = rollback._dt.datetime

            class FixedDateTime(real_datetime):
                @classmethod
                def now(cls, tz=None):
                    return cls(2026, 12, 19, 12, 0, 0, tzinfo=tz)

            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                self._install_runtime(stack, entries, configured)
                stack.enter_context(
                    mock.patch.object(rollback._dt, "datetime", FixedDateTime)
                )
                stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                self.assertEqual(rollback.cmd_restore(args), 0)
            self.assertEqual(prior.read_bytes(), prior_bytes)
            new_path = evidence_dir / "restore-20261219T120000Z-previous-1572-1.json"
            self.assertTrue(new_path.is_file())
            payload = json.loads(new_path.read_text(encoding="utf-8"))
            self.assertEqual(payload["result"], "PASS")
            self.assertTrue((evidence_dir / "last-restore.json").is_file())

    def test_phase2_evidence_collision_exhaustion_and_persistence_failure_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            evidence_dir = tmp / "evidence"
            evidence_dir.mkdir()
            for idx in range(100):
                name = (
                    "restore-20261219T120000Z-previous-1572.json"
                    if idx == 0
                    else f"restore-20261219T120000Z-previous-1572-{idx}.json"
                )
                (evidence_dir / name).write_bytes(f"prior-{idx}".encode("ascii"))
            with self.assertRaises(rollback.RollbackError) as cm:
                rollback._claim_restore_evidence_path(
                    evidence_dir, "20261219T120000Z", "previous", 1572, {"result": "IN_PROGRESS"}
                )
            self.assertIn("unique restore evidence filename", str(cm.exception).lower())
            for idx in range(100):
                name = (
                    "restore-20261219T120000Z-previous-1572.json"
                    if idx == 0
                    else f"restore-20261219T120000Z-previous-1572-{idx}.json"
                )
                self.assertEqual((evidence_dir / name).read_bytes(), f"prior-{idx}".encode("ascii"))
            self.assertEqual(
                len([p for p in evidence_dir.iterdir() if p.is_file()]), 100
            )
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            target = tmp / "existing.json"
            target.write_bytes(b'{"old":true}\n')
            with mock.patch.object(
                rollback.os, "link", side_effect=PermissionError("link denied")
            ):
                with self.assertRaises(OSError):
                    rollback.write_json_atomic(target, {"new": True}, exclusive=True)
            self.assertEqual(target.read_bytes(), b'{"old":true}\n')
            leftovers = [p for p in tmp.iterdir() if p.name.startswith(".existing.json")]
            self.assertEqual(leftovers, [])

    def test_phase2_recovery_reason_matches_actual_failure_phase(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            args, entries, _manifest, configured = self._restore_fixture(tmp)
            with contextlib.ExitStack() as stack:
                self._patch_adapters(stack)
                self._install_runtime(stack, entries, configured, config_rc=1)
                with self.assertRaises(rollback.RollbackError):
                    rollback.cmd_restore(args)
            state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
            self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
            self.assertIn("held_revalidated_before_override", state["recovery_reason"])
            self.assertNotIn("pre_up_revalidation", state["recovery_reason"])
            ev = json.loads(
                next((tmp / "evidence").glob("restore-*.json")).read_text(encoding="utf-8")
            )
            self.assertEqual(ev["failure_phase"], "held_revalidated_before_override")

    def test_phase2_source_image_id_mismatch_and_protected_image_change_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                source_ref = env.entries[1]["services"]["frontend"]["source_ref"]
                env.state["images"][source_ref] = "sha256:" + "1" * 64
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("source image id mismatch", str(cm.exception).lower())
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                context = env.make_context("previous")
                descriptor = env.preflight(context)
                attached = env.augment(env.attach_descriptor(context, descriptor))
                env.state["control"] = env.control_for(attached, descriptor)
                env.mutate_to_target(descriptor)
                env.set_coolify("exited", False, "unhealthy", "no")
                protected_ref = descriptor["selected_target"]["protected_images"]["frontend"]["ref"]
                env.state["images"][protected_ref] = "sha256:" + "7" * 64
                protected, containers = env.supplied_for(descriptor)
                verifier = env.mod.ProductionIndependentQuiescenceVerifier()
                with self.assertRaises(env.mod.AdapterError) as cm:
                    verifier.verify_post_rollback(
                        attached, protected_images=protected, container_states=containers
                    )
                self.assertIn("resolves to", str(cm.exception).lower())

    def test_phase2_failed_preflight_preserves_existing_state_and_host_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._adapter_env(tmp) as env:
                store, adapter, verifier, manager, context = make_quiescence_test_env(tmp)
                lease = manager.acquire(context)
                release_quiescence_cleanly(manager, lease, context, verifier=verifier)
                idle_bytes = store.state_path.read_bytes()
                bad_context = env.make_context("previous", deployment_id=99999)
                actual_manager = rollback.QuiescenceManager(
                    store,
                    env.mod.ProductionHostControlAdapter(),
                    FakeQuiescenceVerifier(),
                )
                with self.assertRaises(rollback.QuiescenceError):
                    actual_manager.acquire(bad_context)
                self.assertEqual(store.state_path.read_bytes(), idle_bytes)
                self._assert_no_mutating_adapter_docker_calls(env)
        with tempfile.TemporaryDirectory() as td:
            with self._adapter_env(Path(td)) as env:
                env.state["host"]["hostname"] = "wrong-host.example"
                context = env.make_context("previous")
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.preflight(context)
                self.assertIn("host", str(cm.exception).lower())

    def test_phase2_loader_constant_matches_repository_adapter_artifact(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        manifest_path = SCRIPT_PATH.parent / "quiescence-package-manifest.json"
        manifest_bytes = manifest_path.read_bytes()
        manifest = json.loads(manifest_bytes.decode("utf-8"))
        validated = rollback.validate_quiescence_package_manifest(
            manifest,
            helper_bytes=SCRIPT_PATH.read_bytes(),
            adapter_bytes=adapter_path.read_bytes(),
        )
        self.assertEqual(
            validated["artifacts"]["adapter"]["sha256"],
            hashlib.sha256(adapter_path.read_bytes()).hexdigest(),
        )
        self.assertEqual(
            manifest_bytes,
            rollback.build_quiescence_package_manifest_bytes(
                SCRIPT_PATH.read_bytes(), adapter_path.read_bytes()
            ),
        )

    def test_phase2_loader_rejects_ancestor_symlink(self):
        artifact = Path("/usr/local/sbin/courtzon-quiescence")
        root_file = SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0)
        root_dir = SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0)
        symlink_dir = SimpleNamespace(st_mode=0o120777, st_uid=0, st_gid=0)

        def fake_lstat(path):
            p = Path(path)
            if p == artifact:
                return root_file
            if p == Path("/usr/local") or str(p) in ("/usr/local", "\\usr\\local"):
                return symlink_dir
            return root_dir

        with mock.patch.object(rollback, "_safe_lstat", side_effect=fake_lstat):
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                rollback._validate_trusted_root_artifact(artifact, "0" * 64)
        self.assertIn("ancestor", str(cm.exception).lower())

    def test_phase2_loader_rejects_file_identity_race_between_lstat_and_fstat(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            artifact = tmp / "artifact.py"
            artifact.write_bytes(b"# synthetic artifact\n")
            digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
            lstat_stat = SimpleNamespace(
                st_mode=0o100644, st_uid=0, st_gid=0, st_dev=1, st_ino=11
            )
            fstat_stat = SimpleNamespace(
                st_mode=0o100644, st_uid=0, st_gid=0, st_dev=1, st_ino=22
            )
            root_dir = SimpleNamespace(
                st_mode=0o040755, st_uid=0, st_gid=0, st_dev=1, st_ino=1
            )

            def fake_lstat(path):
                return lstat_stat if Path(path) == artifact else root_dir

            with mock.patch.object(
                rollback, "_safe_lstat", side_effect=fake_lstat
            ), mock.patch.object(
                rollback, "_safe_fstat", return_value=fstat_stat
            ):
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                    rollback._read_verified_artifact_bytes(artifact, digest)
        self.assertIn("identity changed", str(cm.exception).lower())

    def test_phase2_phase0_and_phase1_read_only_invariants_remain_intact(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            entries = manifest_entries()
            manifest_path = tmp / "manifest.json"
            manifest_bytes = json.dumps(manifest_v1(entries)).encode("utf-8")
            manifest_path.write_bytes(manifest_bytes)
            with self.assertRaises(rollback.LegacyPhase0RestrictionError):
                rollback.enforce_phase0_legacy_destructive_restriction("sync")
            args = SimpleNamespace(
                project=PROJECT,
                state_dir=str(tmp),
                manifest=str(manifest_path),
                status=str(tmp / "status.json"),
                host_prune_cron=str(tmp / "cron"),
                role="previous",
                deployment_id=None,
                output=str(tmp / "rendered.yml"),
            )
            with self.assertRaises(rollback.LegacyPhase0RestrictionError):
                rollback.cmd_sync(args)
            with self.assertRaises(rollback.LegacyPhase0RestrictionError):
                rollback.cmd_render_restore(args)
            self.assertEqual(manifest_path.read_bytes(), manifest_bytes)
            self.assertFalse((tmp / "rendered.yml").exists())
            # Read-only dry-run manifest v1/v2 remains adapter-free/read-only.
            for builder in (manifest_v1, manifest_v2):
                data = json.dumps(builder(entries)).encode("utf-8")
                manifest_path.write_bytes(data)
                dry_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    manifest=str(manifest_path),
                    host_prune_cron=str(tmp / "cron"),
                    role="previous",
                    deployment_id=None,
                    compose_project=PROJECT,
                    compose_file=str(tmp / "compose.yml"),
                    override_file=str(tmp / "override.yml"),
                    evidence_dir=str(tmp / "evidence"),
                    apply=False,
                    wait_seconds=0,
                )
                (tmp / "compose.yml").write_text("services: {}\n", encoding="utf-8")
                with mock.patch.object(
                    rollback,
                    "_load_verified_production_quiescence_adapters",
                    side_effect=AssertionError("read-only must not load adapter"),
                ), mock.patch.object(
                    rollback, "assert_host_prune_safe", return_value={"safe": True}
                ), mock.patch.object(
                    rollback, "require_valid_coolify_config", return_value=valid_config(5)
                ), mock.patch.object(
                    rollback, "require_valid_capacity", return_value={}
                ), mock.patch.object(
                    rollback,
                    "evaluate_manifest_entry",
                    return_value={"verified": True, "errors": [], "error_items": []},
                ), mock.patch.object(
                    rollback, "write_text_atomic_safe", side_effect=AssertionError("write")
                ), mock.patch.object(
                    rollback, "write_json_atomic", side_effect=AssertionError("write")
                ), mock.patch.object(
                    rollback, "docker_capture", side_effect=AssertionError("docker")
                ), contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(rollback.cmd_restore(dry_args), 0)
                self.assertEqual(manifest_path.read_bytes(), data)
                self.assertFalse((tmp / "override.yml").exists())


class Phase2RemediationTests(unittest.TestCase):
    """Gate 3E Phase 2 remediation integrated synthetic tests (F-P2-01..07)."""

    def _load_adapter_module(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        spec = importlib.util.spec_from_file_location(
            f"phase2_remediation_adapter_{time.time_ns()}", adapter_path
        )
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module._ROLLBACK_MODULE = rollback
        return module

    def _logical_tmp_root(self, tmp: Path) -> str:
        raw = tmp.resolve().as_posix()
        if os.name == "nt":
            drive, rest = raw.split(":", 1)
            self.assertEqual(len(drive), 1)
            return "/" + rest.lstrip("/")
        return raw

    @contextlib.contextmanager
    def _actual_env(
        self,
        tmp: Path,
        *,
        manifest_builder=manifest_v2,
        entries=None,
        role="previous",
        gate_error=None,
        apply=True,
        wait_seconds=0,
    ):
        entries = entries if entries is not None else manifest_entries()
        manifest_path = tmp / "manifest.json"
        manifest_bytes = (
            json.dumps(manifest_builder(entries), indent=2, sort_keys=True) + "\n"
        ).encode("utf-8")
        manifest_path.write_bytes(manifest_bytes)
        compose_file = tmp / "compose.yml"
        compose_file.write_text("services:\n  frontend: {}\n  backend: {}\n", encoding="utf-8")
        target_entry = next(e for e in entries if e["role"] == role)
        configured = "\n".join(
            [
                target_entry["services"]["frontend"]["retained_ref"],
                target_entry["services"]["backend"]["retained_ref"],
            ]
        )
        args = SimpleNamespace(
            project=PROJECT,
            state_dir=str(tmp),
            manifest=str(manifest_path),
            host_prune_cron=str(tmp / "cron"),
            role=role,
            deployment_id=None,
            compose_project=PROJECT,
            compose_file=str(compose_file),
            override_file=str(tmp / "override.yml"),
            evidence_dir=str(tmp / "evidence"),
            apply=apply,
            wait_seconds=wait_seconds,
        )
        mod = self._load_adapter_module()
        host = {
            "hostname": mod.EXPECTED_HOSTNAME,
            "boot_id": "boot-remediation-1",
            "machine_id": mod.EXPECTED_MACHINE_ID,
        }
        state = {
            "host": copy.deepcopy(host),
            "containers": {},
            "services": {},
            "supporting": {},
            "images": {},
            "network_volume": {},
            "extra_rows": [],
            "calls": [],
            "fail_commands": {},
        }
        current = next(e for e in entries if e["role"] == "current")
        for entry in entries:
            for svc in ("frontend", "backend"):
                item = entry["services"][svc]
                state["images"][item["source_ref"]] = item["image_id"]
                state["images"][item["retained_ref"]] = item["image_id"]
        for svc in ("frontend", "backend", "mysql", "redis"):
            cid = hashlib.sha256(f"baseline-{svc}".encode()).hexdigest()[:64]
            state["services"][svc] = cid
            if svc in ("frontend", "backend"):
                config_image = current["services"][svc]["source_ref"]
                image_id = current["services"][svc]["image_id"]
                name = f"{PROJECT}-{svc}-1"
            elif svc == "mysql":
                config_image = "mysql:8.0"
                image_id = "sha256:" + hashlib.sha256(b"mysql-image").hexdigest()
                name = f"{PROJECT}-mysql-1"
                state["network_volume"][cid] = 'default|[{"Type":"volume","Name":"courtzon-mysql"}]'
            else:
                config_image = "redis:7"
                image_id = "sha256:" + hashlib.sha256(b"redis-image").hexdigest()
                name = f"{PROJECT}-redis-1"
                state["network_volume"][cid] = 'default|[{"Type":"volume","Name":"courtzon-redis"}]'
            state["containers"][cid] = {
                "id": cid,
                "name": name,
                "config_image": config_image,
                "image_id": image_id,
                "status": "running",
                "running": True,
                "paused": False,
                "restarting": False,
                "restart_policy": "unless-stopped",
                "restart_count": 0,
                "started_at": "2026-12-19T00:00:00Z",
                "health": "healthy",
            }
        for name in mod.SUPPORTING_CONTAINERS:
            cid = hashlib.sha256(f"support-{name}".encode()).hexdigest()[:64]
            state["supporting"][name] = cid
            state["containers"][cid] = {
                "id": cid,
                "name": name,
                "config_image": f"docker.io/example/{name}:1",
                "image_id": "sha256:" + hashlib.sha256(f"img-{name}".encode()).hexdigest(),
                "status": "running",
                "running": True,
                "paused": False,
                "restarting": False,
                "restart_policy": "always",
                "restart_count": 0,
                "started_at": "2026-12-19T00:00:00Z",
                "health": "healthy",
            }
        coolify_id = mod.EXPECTED_COOLIFY_CONTAINER_ID
        state["containers"][coolify_id] = {
            "id": coolify_id,
            "name": mod.EXPECTED_COOLIFY_CONTAINER_NAME,
            "config_image": mod.EXPECTED_COOLIFY_IMAGE_REF,
            "image_id": mod.EXPECTED_COOLIFY_IMAGE_ID,
            "status": "running",
            "running": True,
            "paused": False,
            "restarting": False,
            "restart_policy": mod.ORIGINAL_COOLIFY_RESTART_POLICY,
            "restart_count": 0,
            "started_at": "2026-12-19T00:00:00Z",
            "health": "healthy",
        }

        def fake_docker(cmd, timeout=30, check=True):
            cmd = list(cmd)
            state["calls"].append(cmd)

            def ok(stdout="", rc=0, stderr=""):
                return subprocess.CompletedProcess(["/usr/bin/docker", *cmd], rc, stdout, stderr)

            if not cmd:
                raise AssertionError("invalid synthetic docker call")
            failure = state["fail_commands"].get(tuple(cmd[:2]))
            if failure is not None:
                return ok("", 1, str(failure))
            if cmd[0] == "version":
                return ok("27.0.0\n")
            if cmd[0] == "image" and len(cmd) >= 5 and cmd[1] == "inspect" and cmd[3] == "{{.Id}}":
                ref = cmd[4]
                if ref in state["images"]:
                    return ok(state["images"][ref] + "\n")
                return ok("", 1, "missing image")
            if cmd[0] == "images":
                lines = [
                    f"{ref}|{image_id}|sha256:{hashlib.sha256(ref.encode()).hexdigest()}|2026-12-19T00:00:00Z"
                    for ref, image_id in sorted(state["images"].items())
                ]
                return ok("\n".join(lines) + ("\n" if lines else ""))
            if cmd[0] == "events":
                return ok("")
            if cmd[0] == "ps":
                fmt = ""
                if "--format" in cmd:
                    fmt = cmd[cmd.index("--format") + 1]
                if any("com.docker.compose.project=" in a for a in cmd):
                    lines = []
                    for svc, cid in state["services"].items():
                        row = state["containers"][cid]
                        lines.append(f"{cid}|{svc}|{row['name']}")
                    lines.extend(state["extra_rows"])
                    return ok("\n".join(lines) + ("\n" if lines else ""))
                if fmt == "{{.ID}}":
                    for arg in cmd:
                        if arg.startswith("label=com.docker.compose.service="):
                            svc = arg.split("=", 1)[1]
                            if svc in state["services"]:
                                return ok(state["services"][svc] + "\n")
                    return ok("")
                if fmt == "{{.Names}}|{{.Image}}":
                    lines = []
                    for row in state["containers"].values():
                        if row["running"] and row["name"] != mod.EXPECTED_COOLIFY_CONTAINER_NAME:
                            lines.append(f"{row['name']}|{row['config_image']}")
                    return ok("\n".join(lines) + ("\n" if lines else ""))
                if fmt == "{{.ID}}|{{.Names}}|{{.Image}}":
                    lines = [f"{row['id']}|{row['name']}|{row['config_image']}" for row in state["containers"].values()]
                    return ok("\n".join(sorted(lines)) + ("\n" if lines else ""))
                return ok("")
            if cmd[0] == "inspect":
                fmt = cmd[2] if len(cmd) > 2 else ""
                target = cmd[-1]
                if "HostConfig.NetworkMode" in fmt:
                    if target not in state["network_volume"]:
                        return ok("", 1, "missing network/volume target")
                    return ok(state["network_volume"][target] + "\n")
                row = state["containers"].get(target)
                if row is None:
                    for item in state["containers"].values():
                        if item["name"] == target or item["id"] == target:
                            row = item
                            break
                if row is None:
                    return ok("", 1, "no such container")
                out = "|".join(
                    [
                        row["id"], "/" + row["name"], row["config_image"], row["image_id"],
                        row["status"], str(row["running"]).lower(), str(row["paused"]).lower(),
                        str(row["restarting"]).lower(), row["restart_policy"], str(row["restart_count"]),
                        row["started_at"], row["health"],
                    ]
                )
                return ok(out + "\n")
            if cmd[0] == "update" and len(cmd) >= 4 and cmd[1] == "--restart":
                row = state["containers"].get(cmd[-1])
                if row is None:
                    return ok("", 1, "no such container")
                row["restart_policy"] = cmd[2]
                return ok("updated\n")
            if cmd[0] == "stop":
                row = state["containers"].get(cmd[-1])
                if row is None:
                    return ok("", 1, "no such container")
                row["status"] = "exited"
                row["running"] = False
                row["health"] = "unhealthy"
                return ok("stopped\n")
            if cmd[0] == "start":
                row = state["containers"].get(cmd[-1])
                if row is None:
                    return ok("", 1, "no such container")
                row["status"] = "running"
                row["running"] = True
                row["health"] = "healthy"
                return ok("started\n")
            return ok("", 1, "unsupported synthetic docker command")

        # Synthetic fixed cleanup gate files (Production constants re-bound in
        # this isolated test fixture only; source constants remain unchanged).
        logical_root = self._logical_tmp_root(tmp)
        gate_contents = {
            "courtzon-rollback-sync": b"0 0 * * * root true # synthetic rollback sync\n",
            "docker-image-prune": b"0 0 * * * root true # synthetic image prune\n",
            "docker-builder-prune": b"0 0 * * * root true # synthetic builder prune\n",
        }
        gate_specs = {}
        gate_paths = []
        for name, content in gate_contents.items():
            logical = f"{logical_root}/etc/cron.d/{name}"
            real = Path(logical)
            real.parent.mkdir(parents=True, exist_ok=True)
            real.write_bytes(content)
            st = real.lstat()
            gate_specs[logical] = {
                "sha256": hashlib.sha256(content).hexdigest(),
                "size": len(content),
                "mode": 0o644,
                "uid": 0,
                "gid": 0,
                "mtime_ns": st.st_mtime_ns,
            }
            gate_paths.append(logical)
        gate_set_sha = hashlib.sha256(
            json.dumps(gate_specs, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()

        real_lstat = Path.lstat
        fd_paths = {}

        def logical_key(path) -> str:
            p = Path(path)
            try:
                return p.resolve().as_posix()
            except OSError:
                return p.as_posix()

        def synth_mode_for(path):
            p = Path(path)
            if p.name.endswith(".orig") or p.name == "control.json":
                return 0o100600
            for spec in gate_specs.values():
                if p.name in (Path(gate_contents_key).name for gate_contents_key in gate_specs):
                    pass
            key = str(p)
            for logical, spec in gate_specs.items():
                if Path(logical).resolve() == p.resolve():
                    return 0o100000 | spec["mode"]
            return 0o100644

        def synth_stat(real, mode, nlink):
            return SimpleNamespace(
                st_mode=mode,
                st_uid=0,
                st_gid=0,
                st_nlink=nlink,
                st_dev=getattr(real, "st_dev", 1),
                st_ino=getattr(real, "st_ino", 1),
                st_size=getattr(real, "st_size", 0),
                st_mtime_ns=getattr(real, "st_mtime_ns", 0),
                st_atime_ns=getattr(real, "st_atime_ns", 0),
            )

        root_dir = SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2)

        def wrapped_lstat(path):
            p = Path(path)
            try:
                real = real_lstat(p)
            except OSError:
                return root_dir
            if p.is_dir():
                return SimpleNamespace(
                    st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                    st_dev=real.st_dev, st_ino=real.st_ino,
                )
            return synth_stat(real, synth_mode_for(p), getattr(real, "st_nlink", 1))

        def wrapped_open_fd(path):
            flags = (
                os.O_RDONLY
                | getattr(os, "O_NOFOLLOW", 0)
                | getattr(os, "O_CLOEXEC", 0)
                | getattr(os, "O_BINARY", 0)
            )
            fd = os.open(str(path), flags)
            fd_paths[fd] = Path(path)
            return fd

        def wrapped_fstat(fd):
            real = os.fstat(fd)
            p = fd_paths.get(fd)
            mode = synth_mode_for(p) if p is not None else 0o100644
            return synth_stat(real, mode, getattr(real, "st_nlink", 1))

        def mutate_to_target(target_entry=None):
            chosen = target_entry or target_entry_ref["entry"]
            for idx, svc in enumerate(("frontend", "backend")):
                old_cid = state["services"][svc]
                old_row = state["containers"].get(old_cid, {})
                new_cid = hashlib.sha256(
                    f"target-{svc}-{time.time_ns()}-{idx}".encode()
                ).hexdigest()[:64]
                new_row = copy.deepcopy(old_row)
                new_row.update(
                    {
                        "id": new_cid,
                        "name": f"{PROJECT}-{svc}-target",
                        "config_image": chosen["services"][svc]["retained_ref"],
                        "image_id": chosen["services"][svc]["image_id"],
                        "status": "running",
                        "running": True,
                        "paused": False,
                        "restarting": False,
                        "health": "healthy",
                        "started_at": "2026-12-19T00:00:05Z",
                    }
                )
                state["containers"][new_cid] = new_row
                state["containers"].pop(old_cid, None)
                state["services"][svc] = new_cid

        target_entry_ref = {"entry": target_entry}
        clock = {"now": 1000.0}

        def fake_monotonic():
            clock["now"] += 10.0
            return clock["now"]

        stack = contextlib.ExitStack()
        try:
            mod.MANIFEST_PATH = manifest_path
            mod.STATE_DIR = tmp / "quiescence"
            mod.GATES_DIR = mod.STATE_DIR / "gates"
            mod.EVIDENCE_DIR = mod.STATE_DIR / "evidence"
            mod.CONTROL_PATH = mod.STATE_DIR / "control.json"
            mod.EXPECTED_GATES = copy.deepcopy(gate_specs)
            mod.EXPECTED_GATE_PATHS = tuple(gate_paths)
            mod._require_root = lambda: None
            mod._docker_cli_available = lambda: True
            mod._read_host_identity = lambda: copy.deepcopy(state["host"])
            mod._rollback = lambda: rollback
            mod._docker = fake_docker
            mod._validate_fixed_path = lambda path, **kwargs: Path(path)
            mod._trusted_lstat = wrapped_lstat
            mod._safe_open_fd = wrapped_open_fd
            mod._safe_fstat = wrapped_fstat
            mod._scan_cron_cleanup_matches = lambda allow_original_expected=False: []
            mod._scan_systemd_cleanup_units = lambda: []
            mod._host_cleanup_processes = lambda: []
            mod._host_upgrade_processes = lambda: []
            mod._scan_host_processes = lambda regex=None: []
            if gate_error is not None:
                original_verify_all = mod._verify_all_gates_original

                def failing_verify_all():
                    raise mod.AdapterError(str(gate_error))

                mod._verify_all_gates_original = failing_verify_all
            stack.enter_context(mock.patch.object(mod.os, "chown", lambda *a, **k: None, create=True))
            stack.enter_context(mock.patch.object(rollback, "QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES", tuple(gate_paths)))
            stack.enter_context(mock.patch.object(rollback, "QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256", gate_set_sha))
            stack.enter_context(mock.patch.object(mod.time, "monotonic", side_effect=fake_monotonic))
            stack.enter_context(mock.patch.object(mod.time, "sleep", return_value=None))
            adapter = mod.ProductionHostControlAdapter()
            verifier = mod.ProductionIndependentQuiescenceVerifier()
            stack.enter_context(mock.patch.object(rollback, "get_active_quiescence_control_adapter", return_value=adapter))
            stack.enter_context(mock.patch.object(rollback, "get_active_quiescence_verifier", return_value=verifier))
            env = SimpleNamespace(
                mod=mod,
                tmp=tmp,
                entries=entries,
                target_entry=target_entry,
                manifest_path=manifest_path,
                manifest_bytes=manifest_bytes,
                compose_file=compose_file,
                configured=configured,
                args=args,
                state=state,
                adapter=adapter,
                verifier=verifier,
                gate_specs=gate_specs,
                gate_paths=tuple(gate_paths),
                gate_set_sha=gate_set_sha,
                mutate_to_target=mutate_to_target,
                set_target_entry=lambda entry: target_entry_ref.__setitem__("entry", entry),
                set_coolify=lambda status="exited", running=False, health="unhealthy", policy="no": state["containers"][coolify_id].update(
                    {"status": status, "running": running, "health": health, "restart_policy": policy}
                ),
            )
            yield env
        finally:
            stack.close()

    def _install_actual_restore_runtime(
        self,
        env,
        stack,
        *,
        config_rc=0,
        up_rc=0,
        up_mutates=True,
        evaluate_fn=None,
        revalidate_fn=None,
        on_up=None,
    ):
        entries = env.entries
        target_entry = env.target_entry
        healthy = {
            "frontend": [
                {
                    "container_id": "frontend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": target_entry["services"]["frontend"]["image_id"],
                    "config_image": target_entry["services"]["frontend"]["retained_ref"],
                }
            ],
            "backend": [
                {
                    "container_id": "backend-cid",
                    "status": "running",
                    "health": "healthy",
                    "image_id": target_entry["services"]["backend"]["image_id"],
                    "config_image": target_entry["services"]["backend"]["retained_ref"],
                }
            ],
        }
        capture_calls = []
        states_calls = []
        revalidate_kwargs = []

        def fake_capture(command, **kwargs):
            capture_calls.append(list(command))
            if "config" in command:
                if config_rc != 0:
                    return subprocess.CompletedProcess(command, config_rc, "", "config failed")
                return subprocess.CompletedProcess(command, 0, env.configured + "\n", "")
            if "up" in command:
                if up_rc != 0:
                    return subprocess.CompletedProcess(command, up_rc, "", "up failed")
                if up_mutates:
                    env.mutate_to_target()
                if on_up is not None:
                    on_up(env)
                return subprocess.CompletedProcess(command, 0, "compose-up-ok\n", "")
            raise AssertionError(command)

        def fake_states(compose_project):
            states_calls.append(compose_project)
            if len(states_calls) == 1:
                return {"frontend": [], "backend": []}
            return copy.deepcopy(healthy)

        def fake_check(command, what, **kwargs):
            if command[:2] == ["exec", "backend-cid"] and command[-1] == "/app/git-commit.txt":
                return subprocess.CompletedProcess(command, 0, target_entry["commit"] + "\n", "")
            raise AssertionError(command)

        stack.enter_context(mock.patch.object(rollback, "assert_host_prune_safe", return_value={"safe": True}))
        stack.enter_context(mock.patch.object(rollback, "require_valid_coolify_config", return_value=valid_config(5)))
        stack.enter_context(mock.patch.object(rollback, "require_valid_capacity", return_value={}))
        if evaluate_fn is not None:
            stack.enter_context(mock.patch.object(rollback, "evaluate_manifest_entry", side_effect=evaluate_fn))
        else:
            stack.enter_context(
                mock.patch.object(
                    rollback,
                    "evaluate_manifest_entry",
                    return_value={"verified": True, "errors": [], "error_items": []},
                )
            )
        if revalidate_fn is not None:
            stack.enter_context(mock.patch.object(rollback, "revalidate_restore_target", side_effect=revalidate_fn))
        else:
            def default_revalidate(*a, **k):
                revalidate_kwargs.append(copy.deepcopy(k))
                return target_entry
            stack.enter_context(mock.patch.object(rollback, "revalidate_restore_target", side_effect=default_revalidate))
        stack.enter_context(mock.patch.object(rollback, "collect_compose_container_states", side_effect=fake_states))
        stack.enter_context(mock.patch.object(rollback, "docker_capture", side_effect=fake_capture))
        stack.enter_context(mock.patch.object(rollback, "docker_check", side_effect=fake_check))
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_backend_node_health",
                return_value={
                    "live": {"status": 200, "body": '{"status":"ok"}'},
                    "version": {"status": 404, "body": ""},
                },
            )
        )
        stack.enter_context(
            mock.patch.object(
                rollback,
                "run_frontend_http_check",
                return_value={"http_status": 200, "index_html_sha256": INDEX_HASH},
            )
        )
        stack.enter_context(mock.patch.object(rollback, "inspect_image", side_effect=make_inspect_image()))
        return {
            "capture_calls": capture_calls,
            "states_calls": states_calls,
            "revalidate_kwargs": revalidate_kwargs,
        }

    def test_remediation_integrated_actual_adapter_restore_success(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                acquired_leases = []
                original_acquire = rollback.QuiescenceManager.acquire

                def capture_acquire(manager, context):
                    lease = original_acquire(manager, context)
                    acquired_leases.append(copy.deepcopy(lease))
                    return lease

                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack)
                    stack.enter_context(
                        mock.patch.object(
                            rollback.QuiescenceManager,
                            "acquire",
                            new=capture_acquire,
                        )
                    )
                    stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                    rc = rollback.cmd_restore(env.args)
                self.assertEqual(rc, 0)
                self.assertEqual(len(acquired_leases), 1)
                acquired_context = acquired_leases[0]["context"]
                acquired_descriptor = acquired_context["target_descriptor"]
                self.assertEqual(
                    acquired_descriptor["acquisition_id"],
                    acquired_leases[0]["acquisition_id"],
                )
                self.assertEqual(
                    acquired_context["target_aware_contract_version"], 2
                )
                self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertEqual(state["release"]["result"], "RELEASED")
                evidence = json.loads((tmp / "evidence" / "last-restore.json").read_text(encoding="utf-8"))
                self.assertEqual(evidence["result"], "PASS")
                self.assertTrue(evidence["post_restore_verified"])
                self.assertTrue(evidence["quiescence"]["critical_section_completed"])
                self.assertTrue(evidence["quiescence"]["verified_after_lock"])
                self.assertTrue(evidence["quiescence"]["verified_after_critical_section"])
                self.assertEqual(
                    evidence["quiescence"]["target_descriptor_sha256"],
                    acquired_descriptor["evidence_hash"],
                )
                self.assertEqual(
                    evidence["quiescence"]["acquisition_id"],
                    acquired_leases[0]["acquisition_id"],
                )
                self.assertEqual(
                    evidence["quiescence"]["release"]["acquisition_id"],
                    acquired_leases[0]["acquisition_id"],
                )
                self.assertIn("evidence_integrity_hash", evidence)
                # All gate files restored original and control metadata archived/removed.
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertTrue(Path(logical).is_file())
                archive = next((tmp / "quiescence" / "evidence").glob("stage3-control-*.json"))
                archive_payload = json.loads(archive.read_text(encoding="utf-8"))
                self.assertEqual(archive_payload["phase"], "released")
                # Every restore evidence checkpoint carries a valid integrity hash.
                for path in (tmp / "evidence").glob("restore-*.json"):
                    loaded = rollback.load_restore_evidence_file(path, expected_dir=tmp / "evidence")
                    self.assertEqual(loaded["evidence_integrity_hash"], loaded["evidence_integrity_hash"])
                self.assertFalse(any(cmd[0] in ("rm", "rmi", "run", "compose") for cmd in env.state["calls"]))

    def _assert_integrated_failure_closed(
        self,
        env,
        *,
        expected_state,
        expect_up=False,
        expect_override=False,
        expect_post_verified=False,
        runtime=None,
    ):
        root = env.tmp
        state = rollback.QuiescenceStateStore(root / "quiescence").load_state()
        self.assertEqual(state["state"], expected_state)
        self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)
        self.assertFalse((root / "evidence" / "last-restore.json").exists())
        if not expect_override:
            self.assertFalse((root / "override.yml").exists())
        evidence_files = list((root / "evidence").glob("restore-*.json"))
        self.assertTrue(evidence_files)
        evidence = rollback.load_restore_evidence_file(evidence_files[0], expected_dir=root / "evidence")
        self.assertEqual(evidence["result"], "FAIL")
        self.assertEqual(bool(evidence.get("post_restore_verified")), expect_post_verified)
        self.assertIn("failure_phase", evidence)
        self.assertNotEqual(state.get("release", {}).get("result") if isinstance(state.get("release"), dict) else None, "RELEASED")
        if runtime is not None:
            self.assertEqual(
                any("up" in call for call in runtime["capture_calls"]),
                bool(expect_up),
            )
        else:
            if not expect_up:
                self.assertFalse(
                    any(
                        "up" in call
                        for call in env.state["calls"]
                        if isinstance(call, list) and call[:1] == ["compose"]
                    )
                )
        return state, evidence

    def test_remediation_failure_descriptor_creation_and_invalid_descriptor_leave_no_state(self):
        # Descriptor creation failure (preflight raises) -> zero durable state.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                original_preflight = env.mod.ProductionHostControlAdapter.preflight_target

                def fail_preflight(self, context, host_identity):
                    raise env.mod.AdapterError("synthetic descriptor creation failure")

                with mock.patch.object(env.mod.ProductionHostControlAdapter, "preflight_target", fail_preflight):
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertFalse(any(call[:1] in (["stop"], ["update"], ["start"]) for call in env.state["calls"]))

        # Invalid/changed descriptor returned by adapter -> manager rejects before state.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                original_preflight = env.mod.ProductionHostControlAdapter.preflight_target

                def tampered_preflight(self, context, host_identity):
                    descriptor = original_preflight(self, context, host_identity)
                    descriptor["selected_target"]["role"] = "previous_2"
                    return descriptor

                with mock.patch.object(env.mod.ProductionHostControlAdapter, "preflight_target", tampered_preflight):
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())

        # Caller-supplied descriptor substitution rejected before state.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
                forged = synthetic_target_descriptor(request, env.state["host"], "acq-" + "b" * 32)
                request["target_descriptor"] = forged
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                    manager.acquire(request)
                self.assertIn("caller-supplied target descriptor", str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())

    def test_remediation_failure_preflight_gate_rejection_zero_state_zero_docker(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            # Direct actual adapter preflight with invalid gate file: no Docker calls, no state.
            with self._actual_env(tmp, gate_error="synthetic gate corruption") as env:
                # Restore original verify function is replaced by env gate_error lambda.
                request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
                ctx = copy.deepcopy(request)
                ctx["quiescence"] = {
                    "owner": copy.deepcopy(QUIESCENCE_OWNER),
                    "host_identity": copy.deepcopy(env.state["host"]),
                    "acquisition_id": "acq-" + "c" * 32,
                    "action": "preflight_target",
                }
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.adapter.preflight_target(ctx, copy.deepcopy(env.state["host"]))
                self.assertIn("gate", str(cm.exception).lower())
                self.assertEqual(env.state["calls"], [])
                self.assertFalse((tmp / "quiescence").exists())
            # Full manager acquisition path also leaves zero state and zero Docker calls.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp, gate_error="synthetic gate corruption") as env:
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
                with self.assertRaises(rollback.QuiescenceError):
                    manager.acquire(request)
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertEqual(env.state["calls"], [])


    def test_remediation_failure_injection_matrix_actual_adapter(self):
        # 1. Image verification failure (helper evaluate returns unverified).
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(
                        env,
                        stack,
                        evaluate_fn=lambda *a, **k: {
                            "verified": False,
                            "errors": ["synthetic image verification failure"],
                            "error_items": [{"code": "synthetic_image_failure"}],
                        },
                    )
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertEqual(runtime["capture_calls"], [])
                self.assertEqual(runtime["states_calls"], [])

        # 2. Acquisition failure after ACQUIRING intent (adapter raises; actual compensation).
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                def fail_prevent(self, context):
                    raise env.mod.AdapterError("synthetic acquisition prevention failure")

                with mock.patch.object(
                    env.mod.ProductionHostControlAdapter,
                    "prevent_new_cleanup_admission",
                    fail_prevent,
                ):
                    with self.assertRaises((rollback.QuiescenceError, rollback.RollbackError)):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_FAILED)
                self.assertTrue(state.get("release", {}).get("partial_acquisition_compensated"))
                self.assertEqual(state.get("release", {}).get("failed_state"), rollback.QUIESCENCE_STATE_ACQUIRING)
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertTrue(Path(logical).is_file())

        # 3. HELD verification failure after valid acquisition -> recovery required, no override/evidence.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with mock.patch.object(
                    rollback.QuiescenceManager,
                    "verify_held_for_rollback",
                    side_effect=rollback.QuiescenceStateStaleError("synthetic HELD loss"),
                ):
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertTrue((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())
                    self.assertTrue((tmp / "quiescence" / "gates" / (Path(logical).name + ".orig")).is_file())

        # 4. Compose config failure after initial evidence + override writes.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack, config_rc=1)
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state, evidence = self._assert_integrated_failure_closed(
                    env,
                    expected_state=rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    expect_up=False,
                    expect_override=True,
                    expect_post_verified=False,
                    runtime=runtime,
                )
                self.assertTrue((tmp / "override.yml").exists())
                self.assertTrue(any("config" in call for call in runtime["capture_calls"]))
                self.assertFalse(any("up" in call for call in runtime["capture_calls"]))
                self.assertEqual(evidence["result"], "FAIL")

        # 5. Compose up failure (nonzero exit) leaves recovery required, no post verify/release.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack, up_rc=1)
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state, evidence = self._assert_integrated_failure_closed(
                    env,
                    expected_state=rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    expect_up=True,
                    expect_override=True,
                    expect_post_verified=False,
                    runtime=runtime,
                )
                self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
                self.assertTrue((tmp / "quiescence" / "control.json").exists())

        # 6. Target state change during critical section -> actual verifier rejects transition.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                def corrupt_frontend_after_up(env_arg):
                    frontend_cid = env_arg.state["services"]["frontend"]
                    env_arg.state["containers"][frontend_cid]["image_id"] = "sha256:" + "0" * 64

                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(
                        env, stack, on_up=corrupt_frontend_after_up
                    )
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state, evidence = self._assert_integrated_failure_closed(
                    env,
                    expected_state=rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    expect_up=True,
                    expect_override=True,
                    expect_post_verified=False,
                    runtime=runtime,
                )
                self.assertEqual(evidence["result"], "FAIL")
                self.assertTrue(any("up" in call for call in runtime["capture_calls"]))
                self.assertTrue((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())

        # 7. Post-restore verifier failure.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack)
                    with mock.patch.object(
                        env.mod.ProductionIndependentQuiescenceVerifier,
                        "verify_post_rollback",
                        side_effect=env.mod.AdapterError("synthetic post-verifier rejection"),
                    ):
                        with self.assertRaises(rollback.RollbackError):
                            rollback.cmd_restore(env.args)
                state, evidence = self._assert_integrated_failure_closed(
                    env,
                    expected_state=rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    expect_up=True,
                    expect_override=True,
                    expect_post_verified=False,
                    runtime=runtime,
                )
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertTrue((tmp / "quiescence" / "control.json").exists())

        # 8. Release failure after successful post-restore verification.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack)
                    with mock.patch.object(
                        env.mod.ProductionHostControlAdapter,
                        "release_cleanup_gates",
                        side_effect=env.mod.AdapterError("synthetic release failure"),
                    ):
                        with self.assertRaises(rollback.RollbackError):
                            rollback.cmd_restore(env.args)
                state, evidence = self._assert_integrated_failure_closed(
                    env,
                    expected_state=rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    expect_up=True,
                    expect_override=True,
                    expect_post_verified=True,
                    runtime=runtime,
                )
                self.assertTrue(evidence["post_restore_verified"])
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
                self.assertTrue((tmp / "quiescence" / "control.json").exists())

        # 9. Exception recovery marking failure itself is recorded, never PASS/IDLE.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with contextlib.ExitStack() as stack:
                    runtime = self._install_actual_restore_runtime(env, stack, up_rc=1)
                    with mock.patch.object(
                        rollback.QuiescenceManager,
                        "mark_recovery_required",
                        side_effect=rollback.QuiescencePersistenceError("synthetic recovery persistence failure"),
                    ):
                        with self.assertRaises(rollback.RollbackError):
                            rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
                evidence_files = list((tmp / "evidence").glob("restore-*.json"))
                self.assertTrue(evidence_files)
                evidence = rollback.load_restore_evidence_file(
                    evidence_files[0], expected_dir=tmp / "evidence"
                )
                self.assertEqual(evidence["result"], "FAIL")
                self.assertIn("quiescence_recovery_error", evidence)
                self.assertTrue((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())
                    self.assertTrue((tmp / "quiescence" / "gates" / (Path(logical).name + ".orig")).is_file())
                self.assertTrue(any("up" in call for call in runtime["capture_calls"]))

    def test_remediation_explicit_recovery_actual_adapter_and_recovery_failure(self):
        # Successful explicit recovery after a HELD failure, using actual adapter/verifier.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with mock.patch.object(
                    rollback.QuiescenceManager,
                    "verify_held_for_rollback",
                    side_effect=rollback.QuiescenceStateStaleError("synthetic HELD loss for recovery"),
                ):
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                acquisition_id = state["acquisition_id"]
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                recover_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    acquisition_id=acquisition_id,
                    confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                )
                with contextlib.redirect_stdout(io.StringIO()) as out:
                    rc = rollback.cmd_recover(recover_args)
                self.assertEqual(rc, rollback.EXIT_HEALTHY)
                payload = json.loads(out.getvalue())
                self.assertEqual(payload["recovery"]["recovery_result"], "EXPLICIT_RECOVERY_RELEASED")
                final_state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(final_state["state"], rollback.QUIESCENCE_STATE_IDLE)
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertTrue(Path(logical).is_file())
                coolify_row = env.state["containers"][env.mod.EXPECTED_COOLIFY_CONTAINER_ID]
                self.assertEqual(coolify_row["status"], "running")
                self.assertTrue(coolify_row["running"])
                self.assertEqual(coolify_row["restart_policy"], env.mod.ORIGINAL_COOLIFY_RESTART_POLICY)
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())

        # Failed explicit recovery retains RECOVERY_REQUIRED and gated state, no PASS.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                with mock.patch.object(
                    rollback.QuiescenceManager,
                    "verify_held_for_rollback",
                    side_effect=rollback.QuiescenceStateStaleError("synthetic HELD loss for recovery failure"),
                ):
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                acquisition_id = state["acquisition_id"]
                recover_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    acquisition_id=acquisition_id,
                    confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                )
                with mock.patch.object(
                    env.mod.ProductionHostControlAdapter,
                    "release_cleanup_gates",
                    side_effect=env.mod.AdapterError("synthetic explicit recovery failure"),
                ):
                    with self.assertRaises((rollback.QuiescenceError, rollback.RollbackError)):
                        rollback.cmd_recover(recover_args)
                retained = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(retained["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertTrue((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())
                    self.assertTrue((tmp / "quiescence" / "gates" / (Path(logical).name + ".orig")).is_file())
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())


    def _gate_preflight_assert_rejected(self, mutator, expected_substring):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                mutator(env, tmp)
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, env.target_entry
                )
                with self.assertRaises(rollback.QuiescenceError) as cm:
                    manager.acquire(request)
                self.assertIn(expected_substring, str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                self.assertEqual(env.state["calls"], [])
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).with_name(Path(logical).name + ".orig").exists())

    def test_remediation_gate_preflight_rejects_every_invalid_scenario_zero_state_zero_docker(self):
        first_gate = None

        def gate_path(env, idx=0):
            return Path(env.gate_paths[idx])

        def missing(env, tmp):
            gate_path(env).unlink()

        def tampered_content(env, tmp):
            p = gate_path(env)
            data = p.read_bytes() + b"# tampered\n"
            p.write_bytes(data)

        def tampered_mtime(env, tmp):
            p = gate_path(env)
            st = p.stat()
            os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000))

        def symlink_metadata(env, tmp):
            original = env.mod._trusted_lstat
            target = str(gate_path(env))

            def fake(path):
                if str(Path(path)) == target or Path(path) == Path(target):
                    return SimpleNamespace(
                        st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=1, st_ino=999,
                    )
                return original(path)

            env.mod._trusted_lstat = fake

        def wrong_owner(env, tmp):
            original = env.mod._trusted_lstat
            target = str(gate_path(env))

            def fake(path):
                st = original(path)
                if str(Path(path)) == target or Path(path) == Path(target):
                    return SimpleNamespace(
                        st_mode=st.st_mode, st_uid=1000, st_gid=st.st_gid, st_nlink=st.st_nlink,
                        st_dev=st.st_dev, st_ino=st.st_ino, st_size=st.st_size,
                        st_mtime_ns=st.st_mtime_ns, st_atime_ns=st.st_atime_ns,
                    )
                return st

            env.mod._trusted_lstat = fake

        def wrong_mode(env, tmp):
            original = env.mod._trusted_lstat
            target = str(gate_path(env))

            def fake(path):
                st = original(path)
                if str(Path(path)) == target or Path(path) == Path(target):
                    return SimpleNamespace(
                        st_mode=0o100664, st_uid=st.st_uid, st_gid=st.st_gid, st_nlink=st.st_nlink,
                        st_dev=st.st_dev, st_ino=st.st_ino, st_size=st.st_size,
                        st_mtime_ns=st.st_mtime_ns, st_atime_ns=st.st_atime_ns,
                    )
                return st

            env.mod._trusted_lstat = fake

        def hardlink_file(env, tmp):
            p = gate_path(env)
            os.link(p, tmp / "gate-hardlink-copy")

        def residual_backup(env, tmp):
            p = gate_path(env)
            backup = env.mod.GATES_DIR / (p.name + ".orig")
            backup.parent.mkdir(parents=True, exist_ok=True)
            backup.write_bytes(b"residual")

        def unexpected_gate_constant(env, tmp):
            extra = str(tmp / "etc" / "cron.d" / "unexpected-gate")
            env.mod.EXPECTED_GATES[extra] = copy.deepcopy(env.mod.EXPECTED_GATES[env.gate_paths[0]])
            env.mod.EXPECTED_GATE_PATHS = tuple(list(env.mod.EXPECTED_GATE_PATHS) + [extra])

        def duplicate_gate_constant(env, tmp):
            paths = list(env.mod.EXPECTED_GATE_PATHS)
            env.mod.EXPECTED_GATE_PATHS = tuple(paths + [paths[0]])

        def gate_hash_mismatch(env, tmp):
            rollback.QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256 = "0" * 64

        def gate_hash_patch(env, tmp):
            # nested patch for the already-active constant
            p = mock.patch.object(rollback, "QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256", "0" * 64)
            p.start()
            env.mod._ctx_test_patch = p

        cases = [
            ("missing", missing, "gate"),
            ("tampered-content", tampered_content, "gate"),
            ("tampered-mtime", tampered_mtime, "mtime"),
            ("symlink", symlink_metadata, "gate"),
            ("wrong-owner", wrong_owner, "gate"),
            ("wrong-mode", wrong_mode, "gate"),
            ("hardlink", hardlink_file, "gate"),
            ("residual-backup", residual_backup, "backup"),
            ("unexpected-gate", unexpected_gate_constant, "gate"),
            ("duplicate-gate", duplicate_gate_constant, "gate"),
            ("gate-set-sha-mismatch", gate_hash_patch, "gate-set"),
        ]
        for label, mutator, expected in cases:
            with self.subTest(case=label):
                start = None
                if label == "gate-set-sha-mismatch":
                    start = mock.patch.object(rollback, "QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256", "0" * 64)
                    start.start()
                try:
                    with tempfile.TemporaryDirectory() as td:
                        tmp = Path(td)
                        with self._actual_env(tmp) as env:
                            if label != "gate-set-sha-mismatch":
                                mutator(env, tmp)
                            else:
                                # env context patches gateway constant to synthetic; override inside active env
                                pass
                            store = rollback.QuiescenceStateStore(tmp / "quiescence")
                            manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                            request = rollback.build_restore_quiescence_context(
                                PROJECT, env.manifest_path, env.target_entry
                            )
                            if label == "gate-set-sha-mismatch":
                                with mock.patch.object(
                                    rollback,
                                    "QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256",
                                    "0" * 64,
                                ):
                                    with self.assertRaises(rollback.QuiescenceError) as cm:
                                        manager.acquire(request)
                            else:
                                with self.assertRaises(rollback.QuiescenceError) as cm:
                                    manager.acquire(request)
                            self.assertIn(expected, str(cm.exception).lower())
                            self.assertFalse((tmp / "quiescence" / "state.json").exists())
                            self.assertFalse((tmp / "quiescence" / "control.json").exists())
                            self.assertEqual(env.state["calls"], [])
                finally:
                    if start is not None:
                        start.stop()

    def _actual_context_and_descriptor(self, env, role="previous", acquisition_id="acq-" + "a" * 32):
        entry = next(e for e in env.entries if e["role"] == role)
        request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, entry)
        preflight_ctx = copy.deepcopy(request)
        preflight_ctx["quiescence"] = {
            "owner": copy.deepcopy(QUIESCENCE_OWNER),
            "host_identity": copy.deepcopy(env.state["host"]),
            "acquisition_id": acquisition_id,
            "action": "preflight_target",
        }
        descriptor = env.adapter.preflight_target(preflight_ctx, copy.deepcopy(env.state["host"]))
        attached = rollback._normalize_quiescence_context({
            "project": request["project"],
            "role": request["role"],
            "deployment_id": request["deployment_id"],
            "commit": request["commit"],
            "manifest_sha256": request["manifest_sha256"],
            "protected_images": copy.deepcopy(request["protected_images"]),
            "expected_host_gates": copy.deepcopy(request["expected_host_gates"]),
            "target_descriptor": descriptor,
            "target_aware_contract_version": 2,
        })
        attached["quiescence"] = {
            "owner": copy.deepcopy(QUIESCENCE_OWNER),
            "host_identity": copy.deepcopy(env.state["host"]),
            "acquisition_id": acquisition_id,
            "action": "test",
        }
        return attached, descriptor

    def test_remediation_descriptor_trust_boundary_tamper_replay_missing_gate_binding(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                context, descriptor = self._actual_context_and_descriptor(env)
                self.assertEqual(rollback.validate_sealed_target_descriptor(descriptor), descriptor)
                self.assertEqual(descriptor["acquisition_id"], context["quiescence"]["acquisition_id"])
                # Helper distinguishes unkeyed self-digest integrity from signature; resealing works.
                resealed = copy.deepcopy(descriptor)
                resealed["selected_target"]["commit"] = "9" * 40
                resealed.pop("evidence_hash", None)
                resealed = rollback.seal_quiescence_evidence(resealed)
                self.assertNotEqual(resealed["evidence_hash"], descriptor["evidence_hash"])
                # Missing/malformed fields rejected.
                for key in (
                    "contract_version", "acquisition_id", "project", "host_identity",
                    "manifest_schema_version", "manifest_sha256", "selected_target",
                    "protected_fleet_invariants", "cleanup_gate_set", "evidence_hash",
                ):
                    broken = copy.deepcopy(descriptor)
                    broken.pop(key)
                    with self.assertRaises(rollback.QuiescenceConfigError):
                        rollback.validate_sealed_target_descriptor(broken)
                bad_acq = copy.deepcopy(descriptor)
                bad_acq["acquisition_id"] = "not-an-acquisition"
                bad_acq.pop("evidence_hash")
                bad_acq = rollback.seal_quiescence_evidence(bad_acq)
                with self.assertRaises(rollback.QuiescenceConfigError):
                    rollback.validate_sealed_target_descriptor(bad_acq)
                # Tampering without reseal rejected.
                for mutate in (
                    lambda d: d["selected_target"].__setitem__("role", "previous_2"),
                    lambda d: d.__setitem__("project", "other_project"),
                    lambda d: d["host_identity"].__setitem__("boot_id", "other-boot"),
                    lambda d: d["cleanup_gate_set"].__setitem__("gate_set_sha256", "0" * 64),
                ):
                    tampered = copy.deepcopy(descriptor)
                    mutate(tampered)
                    with self.assertRaises(rollback.QuiescenceConfigError):
                        rollback.validate_sealed_target_descriptor(tampered)
                # Fixed gate-set identity independently enforced even after self-reseal.
                forged_gate = copy.deepcopy(descriptor)
                forged_gate["cleanup_gate_set"]["gate_set_sha256"] = "0" * 64
                forged_gate.pop("evidence_hash", None)
                forged_gate = rollback.seal_quiescence_evidence(forged_gate)
                with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                    rollback.validate_sealed_target_descriptor(forged_gate)
                self.assertIn("gate set", str(cm.exception).lower())
                forged_paths = copy.deepcopy(descriptor)
                forged_paths["cleanup_gate_set"]["paths"] = list(
                    rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES[:2]
                )
                forged_paths.pop("evidence_hash", None)
                forged_paths = rollback.seal_quiescence_evidence(forged_paths)
                with self.assertRaises(rollback.QuiescenceConfigError):
                    rollback.validate_sealed_target_descriptor(forged_paths)

                # Adapter context binding: wrong acquisition/wrong host/wrong gate-set identity rejected.
                wrong_acq_ctx = copy.deepcopy(context)
                wrong_acq_ctx["quiescence"]["acquisition_id"] = "acq-" + "f" * 32
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.mod._context_target(wrong_acq_ctx)
                self.assertIn("acquisition", str(cm.exception).lower())
                wrong_host_ctx = copy.deepcopy(context)
                wrong_host_ctx["quiescence"]["host_identity"] = {
                    "hostname": "wrong-host", "boot_id": context["quiescence"]["host_identity"]["boot_id"],
                }
                with self.assertRaises(env.mod.AdapterError) as cm:
                    env.mod._context_target(wrong_host_ctx)
                self.assertIn("host", str(cm.exception).lower())
                wrong_gate_ctx = copy.deepcopy(context)
                wrong_gate_ctx["expected_host_gates"] = list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES[:2])
                with self.assertRaises((env.mod.AdapterError, rollback.QuiescenceConfigError)):
                    env.mod._context_target(wrong_gate_ctx)
                # Descriptor-less target-aware path rejected by helper/adapter/manager.
                request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
                with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                    rollback.quiescence_target_descriptor(request)
                self.assertIn("descriptor-less target-aware", str(cm.exception).lower())
                with self.assertRaises(env.mod.AdapterError):
                    env.mod._context_target(request)
                # Caller-supplied descriptor rejection and old-acquisition replay rejection.
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                adapter = FakeQuiescenceControlAdapter()
                adapter.host_identity_value = copy.deepcopy(env.state["host"])
                old_descriptor = copy.deepcopy(descriptor)
                old_descriptor["acquisition_id"] = "acq-" + "1" * 32
                old_descriptor.pop("evidence_hash", None)
                old_descriptor = rollback.seal_quiescence_evidence(old_descriptor)
                # fix descriptor self-consistency after changing acquisition id
                old_descriptor = rollback.validate_sealed_target_descriptor(old_descriptor)
                adapter.preflight_target = lambda ctx, host: copy.deepcopy(old_descriptor)
                manager = rollback.QuiescenceManager(store, adapter, FakeQuiescenceVerifier())
                request_obj = copy.deepcopy(context)
                request_obj.pop("target_descriptor", None)
                request_obj["quiescence"] = {"acquisition_id": "acq-" + "1" * 32, "owner": QUIESCENCE_OWNER,
                                              "host_identity": copy.deepcopy(env.state["host"]), "action": "x"}
                # Build a fresh marker-2 request without descriptor.
                base_req = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
                with self.assertRaises(rollback.QuiescenceOwnershipError) as cm:
                    manager.acquire(base_req)
                # replay old acquisition descriptor is rejected because current acquisition id differs.
                self.assertIn("acquisition_id", str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                # Missing descriptor for target-aware context with adapter returning None rejected.
                adapter_none = FakeQuiescenceControlAdapter()
                adapter_none.preflight_target = lambda ctx, host: None
                manager_none = rollback.QuiescenceManager(store, adapter_none, FakeQuiescenceVerifier())
                with self.assertRaises(rollback.QuiescenceConfigError) as cm2:
                    manager_none.acquire(base_req)
                self.assertIn("descriptor-less path rejected", str(cm2.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                # State and evidence acquisition binding enforced.
                store2 = rollback.QuiescenceStateStore(tmp / "quiescence2")
                fake_adapter = FakeQuiescenceControlAdapter()
                fake_adapter.host_identity_value = copy.deepcopy(QUIESCENCE_HOST_IDENTITY)
                fake_manager = rollback.QuiescenceManager(store2, fake_adapter, FakeQuiescenceVerifier())
                legacy_entry = manifest_entries()[1]
                target_req = rollback.make_quiescence_context(
                    project=PROJECT,
                    role=legacy_entry["role"],
                    deployment_id=legacy_entry["deployment_id"],
                    commit=legacy_entry["commit"],
                    manifest_sha256="a" * 64,
                    protected_images={
                        svc: {
                            "ref": legacy_entry["services"][svc]["retained_ref"],
                            "image_id": legacy_entry["services"][svc]["image_id"],
                        }
                        for svc in rollback.ROLLBACK_SERVICES
                    },
                    target_aware_contract_version=2,
                )
                lease = fake_manager.acquire(target_req)
                state_payload = store2.load_state()
                target_state = copy.deepcopy(state_payload)
                target_state["context"]["target_descriptor"]["acquisition_id"] = "acq-" + "2" * 32
                target_state["context"]["target_descriptor"].pop("evidence_hash", None)
                target_state["context"]["target_descriptor"] = rollback.seal_quiescence_evidence(
                    target_state["context"]["target_descriptor"]
                )
                target_state.pop("state_integrity_hash", None)
                target_state = rollback._seal_state_payload(target_state)
                errors = rollback.quiescence_state_payload_errors(target_state)
                self.assertTrue(any(e["code"] == "state_target_acquisition_mismatch" for e in errors))
                release_quiescence_cleanly(fake_manager, lease, lease["context"])
                # Trust model constant explicit, self-digest not signature.
                self.assertIn("unkeyed", rollback.QUIESCENCE_TARGET_DESCRIPTOR_TRUST_MODEL)

    def _acquire_actual(self, env, tmp):
        request = rollback.build_restore_quiescence_context(PROJECT, env.manifest_path, env.target_entry)
        store = rollback.QuiescenceStateStore(tmp / "quiescence")
        manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
        lease = manager.acquire(request)
        context = rollback._adapt_context(
            lease["context"],
            owner=lease["owner"],
            host_identity=lease["host_identity"],
            acquisition_id=lease["acquisition_id"],
            action="verify_post_rollback",
        )
        return manager, lease, context

    def test_remediation_common_mode_faults_and_verifier_boundary(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                manager, lease, context = self._acquire_actual(env, tmp)
                env.mutate_to_target()
                target_protected = lease["context"]["target_descriptor"]["selected_target"]["protected_images"]
                supplied_protected = {
                    svc: {
                        "ref": target_protected[svc]["ref"],
                        "image_id": target_protected[svc]["image_id"],
                        "observed_image_id": target_protected[svc]["image_id"],
                    }
                    for svc in ("frontend", "backend")
                }
                supplied_containers = {}
                for svc in ("frontend", "backend"):
                    row = env.state["containers"][env.state["services"][svc]]
                    supplied_containers[svc] = {
                        "running": True,
                        "status": "running",
                        "healthy": row["health"] == "healthy",
                        "image_id": row["image_id"],
                        "config_image": row["config_image"],
                    }
                evidence = env.verifier.verify_post_rollback(
                    context,
                    protected_images=supplied_protected,
                    container_states=supplied_containers,
                )
                self.assertEqual(evidence["verifier"]["independence_scope"], "repository_logical_code_path_same_process_shared_module_and_trust_root")
                self.assertFalse(evidence["verifier"]["external_attestation"])
                # Fault A: producer snapshot helper lies (returns forged baseline); verifier's own
                # independent snapshot/transition code still detects actual fleet corruption.
                with mock.patch.object(
                    env.mod,
                    "_snapshot_fleet_raw",
                    side_effect=AssertionError("verifier must not reuse producer snapshot helper"),
                ):
                    frontend_cid = env.state["services"]["frontend"]
                    saved = copy.deepcopy(env.state["containers"][frontend_cid])
                    env.state["containers"][frontend_cid]["image_id"] = "sha256:" + "0" * 64
                    with self.assertRaises(env.mod.AdapterError) as cm:
                        env.verifier.verify_post_rollback(
                            context,
                            protected_images=supplied_protected,
                            container_states=supplied_containers,
                        )
                    self.assertIn("transition", str(cm.exception).lower())
                    env.state["containers"][frontend_cid].update(saved)
                # Fault B: producer transition validator corrupted to always pass; actual verifier
                # code still rejects a partially replaced/baseline fleet state.
                with mock.patch.object(
                    env.mod,
                    "_validate_target_expected_transition",
                    return_value="expected_transition",
                ), mock.patch.object(
                    env.mod,
                    "_validate_target_protected_invariants",
                    side_effect=AssertionError("verifier must use independent protected invariant code"),
                ):
                    baseline = lease["context"]["target_descriptor"]["protected_fleet_invariants"]["application_baseline"]
                    for svc in ("frontend", "backend"):
                        old_cid = env.state["services"][svc]
                        env.state["containers"].pop(old_cid, None)
                        baseline_cid = baseline[svc]["container_id"]
                        row = {
                            "id": baseline_cid,
                            "name": baseline[svc]["name"],
                            "config_image": baseline[svc]["config_image"],
                            "image_id": baseline[svc]["image_id"],
                            "status": "running",
                            "running": True,
                            "paused": False,
                            "restarting": False,
                            "restart_policy": baseline[svc].get("restart_policy", "unless-stopped"),
                            "restart_count": baseline[svc].get("restart_count", 0),
                            "started_at": baseline[svc].get("started_at", "2026-12-19T00:00:00Z"),
                            "health": "healthy",
                        }
                        env.state["containers"][baseline_cid] = row
                        env.state["services"][svc] = baseline_cid
                    with self.assertRaises(env.mod.AdapterError):
                        env.verifier.verify_post_rollback(
                            context,
                            protected_images=supplied_protected,
                            container_states=supplied_containers,
                        )
                # Restore target-like state before testing coolify control-state fault.
                env.mutate_to_target()
                # Fault C: forged control metadata booleans cannot hide actual Coolify running state.
                env.state["containers"][env.mod.EXPECTED_COOLIFY_CONTAINER_ID].update(
                    {"status": "running", "running": True, "health": "healthy", "restart_policy": "always"}
                )
                control_file = tmp / "quiescence" / "control.json"
                if control_file.exists():
                    payload = json.loads(control_file.read_text(encoding="utf-8"))
                    payload["phase"] = "released_ok"
                    payload["docker_ops"] = {"fake": True}
                    control_file.write_text(json.dumps(payload), encoding="utf-8")
                with self.assertRaises(env.mod.AdapterError):
                    env.verifier.verify_post_rollback(
                        context,
                        protected_images=supplied_protected,
                        container_states=supplied_containers,
                    )
                # Verifier-specific data path uses separate verifier snapshot/validator functions.
        # Production-mode separation: verifier module reference is a distinct object when
        # the control module is marked as a verified artifact module.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                mod = env.mod
                marker = SimpleNamespace(__verified_artifact_sha256__="a" * 64)
                loaded = {}

                def fake_loader(name):
                    obj = SimpleNamespace(__name__=name, __verified_artifact_sha256__="a" * 64)
                    loaded[name] = obj
                    return obj

                mod._ROLLBACK_MODULE = marker
                mod._VERIFIER_ROLLBACK_MODULE = None
                with mock.patch.object(mod, "_load_verified_rollback_module", side_effect=fake_loader):
                    verifier_module = mod._verifier_rollback()
                self.assertIsNot(verifier_module, marker)
                self.assertIn("__verified_artifact_sha256__", vars(verifier_module))

    def test_remediation_lazy_library_loading_hardened_path_identity_and_hash(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            library = tmp / "rollback-release.py"
            helper_file = tmp / "rollback-helper.py"
            source = synthetic_canonical_library_source(42)
            library.write_bytes(source)
            helper_file.write_bytes(source)
            adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
            manifest_path = tmp / "package-manifest.json"

            def write_manifest(*, helper_bytes=None, adapter_bytes=None):
                hb = source if helper_bytes is None else helper_bytes
                ab = adapter_path.read_bytes() if adapter_bytes is None else adapter_bytes
                manifest_path.write_bytes(
                    rollback.build_quiescence_package_manifest_bytes(
                        hb,
                        ab,
                        helper_path=helper_file,
                        library_path=library,
                        adapter_path=adapter_path,
                    )
                )

            write_manifest()
            real_lstat = Path.lstat

            def synth_stat(st, mode):
                return SimpleNamespace(
                    st_mode=mode, st_uid=0, st_gid=0, st_nlink=getattr(st, "st_nlink", 1),
                    st_dev=getattr(st, "st_dev", 1), st_ino=getattr(st, "st_ino", 2),
                    st_size=getattr(st, "st_size", len(source)),
                    st_mtime_ns=getattr(st, "st_mtime_ns", 0),
                    st_atime_ns=getattr(st, "st_atime_ns", 0),
                )

            def wrapped_lstat(path):
                p = Path(path)
                try:
                    real = real_lstat(p)
                except OSError:
                    return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
                if p.is_dir():
                    return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
                return synth_stat(real, 0o100644)

            mod = self._load_adapter_module()
            mod._ROLLBACK_MODULE = None
            mod._VERIFIER_ROLLBACK_MODULE = None
            mod.ROLLBACK_LIB_PATH = library
            mod.HELPER_PATH = helper_file
            mod.PACKAGE_MANIFEST_PATH = manifest_path
            mod.ADAPTER_PATH = adapter_path
            mod._validate_fixed_path = lambda path, **kwargs: Path(path)
            mod._trusted_lstat = wrapped_lstat
            mod._safe_open_fd = lambda path: os.open(
                str(path),
                os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_BINARY", 0),
            )
            mod._safe_fstat = lambda fd: synth_stat(os.fstat(fd), 0o100644)
            loaded = mod._rollback()
            self.assertEqual(loaded.SYNTHETIC_LIBRARY_VALUE, 42)
            expected_digest = hashlib.sha256(source).hexdigest()
            self.assertEqual(loaded.__verified_artifact_sha256__, expected_digest)
            # Verified control module marker present for verifier separate-module test.
            mod._ROLLBACK_MODULE.__verified_artifact_sha256__ = expected_digest
            with mock.patch.object(mod, "_load_verified_rollback_module", wraps=mod._load_verified_rollback_module) as loader_mock:
                verifier_module = mod._verifier_rollback()
                self.assertGreaterEqual(loader_mock.call_count, 1)
            self.assertIsNot(verifier_module, mod._ROLLBACK_MODULE)
            self.assertEqual(verifier_module.__verified_artifact_sha256__, expected_digest)
            # Canonical package artifact hash/size mismatch rejected.
            mod._ROLLBACK_MODULE = None
            library.write_bytes(source + b"# changed\n")
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_bad_hash")
            self.assertIn("sha-256", str(cm.exception).lower())
            library.write_bytes(source)
            # Symlink rejected via metadata.
            original_lstat = mod._trusted_lstat
            mod._trusted_lstat = lambda path: (
                synth_stat(real_lstat(Path(path)), 0o120777)
                if Path(path) == library
                else original_lstat(path)
            )
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_symlink")
            self.assertIn("non-symlink", str(cm.exception).lower())
            mod._trusted_lstat = original_lstat
            # Hardlink rejected (real link if supported, plus metadata fallback test).
            try:
                link = tmp / "rollback-hardlink.py"
                os.link(library, link)
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_verified_rollback_module("synthetic_hardlink")
                self.assertIn("hardlink", str(cm.exception).lower())
            finally:
                if (tmp / "rollback-hardlink.py").exists():
                    (tmp / "rollback-hardlink.py").unlink()
            # Identity race between lstat and fstat rejected.
            def fake_fstat(fd):
                st = synth_stat(os.fstat(fd), 0o100644)
                st.st_ino = st.st_ino + 1
                return st
            mod._safe_fstat = fake_fstat
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_identity")
            self.assertIn("identity changed", str(cm.exception).lower())
            mod._safe_fstat = lambda fd: synth_stat(os.fstat(fd), 0o100644)
            # Wrong owner/mode and ancestor symlink rejected.
            mod._trusted_lstat = lambda path: (
                SimpleNamespace(
                    st_mode=0o100644, st_uid=1000, st_gid=0, st_nlink=1,
                    st_dev=1, st_ino=2, st_size=len(source), st_mtime_ns=0, st_atime_ns=0,
                )
                if Path(path) == library
                else original_lstat(path)
            )
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_owner")
            self.assertIn("root-owned", str(cm.exception).lower())
            mod._trusted_lstat = lambda path: (
                SimpleNamespace(
                    st_mode=0o100646, st_uid=0, st_gid=0, st_nlink=1,
                    st_dev=1, st_ino=2, st_size=len(source), st_mtime_ns=0, st_atime_ns=0,
                )
                if Path(path) == library
                else original_lstat(path)
            )
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_mode")
            self.assertIn("group/world writable", str(cm.exception).lower())
            mod._trusted_lstat = lambda path: (
                SimpleNamespace(st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
                if str(Path(path)) == str(tmp.parent) or Path(path) == tmp.parent
                else original_lstat(path)
            )
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_ancestor")
            self.assertIn("ancestor", str(cm.exception).lower())
            mod._trusted_lstat = original_lstat
            # Malformed canonical library source rejected.
            bad_source = b"def broken(:\n"
            helper_file.write_bytes(bad_source)
            library.write_bytes(bad_source)
            write_manifest(helper_bytes=bad_source)
            with self.assertRaises(mod.AdapterError) as cm:
                mod._load_verified_rollback_module("synthetic_malformed")
            self.assertIn("cannot load verified quiescence library", str(cm.exception).lower())

    def test_remediation_restore_evidence_integrity_corruption_replacement_permissions(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            evidence_dir = tmp / "evidence"
            evidence_dir.mkdir()
            target = evidence_dir / "restore-test.json"
            payload = {"result": "IN_PROGRESS", "lifecycle_phase": "pre_destructive_held", "n": 1}
            captured = []
            original_write = rollback.write_json_atomic

            def capture_write(path, data, *a, **k):
                captured.append((str(path), copy.deepcopy(data), copy.deepcopy(k)))
                return original_write(path, data, *a, **k)

            with mock.patch.object(rollback, "write_json_atomic", side_effect=capture_write):
                sealed = rollback._write_restore_evidence_file(
                    target, payload, evidence_dir=evidence_dir
                )
            self.assertIn("evidence_integrity_hash", sealed)
            self.assertEqual(captured[-1][2].get("mode"), 0o600)
            self.assertIsNone(captured[-1][2].get("parent_mode"))
            loaded = rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            self.assertEqual(loaded, sealed)
            # Corrupted/truncated JSON rejected, cannot be mistaken for completed checkpoint.
            original_bytes = target.read_bytes()
            target.write_bytes(original_bytes[: len(original_bytes) // 2])
            with self.assertRaises(rollback.RollbackError):
                rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            # Tampered field without recomputing hash rejected.
            tampered = dict(loaded)
            tampered["result"] = "PASS"
            target.write_text(json.dumps(tampered, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            with self.assertRaises(rollback.RollbackError) as cm:
                rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            self.assertIn("integrity hash mismatch", str(cm.exception).lower())
            # Missing integrity field rejected.
            missing = dict(loaded)
            missing.pop("evidence_integrity_hash")
            target.write_text(json.dumps(missing, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            with self.assertRaises(rollback.RollbackError) as cm:
                rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            self.assertIn("missing/invalid", str(cm.exception).lower())
            # Replacement file with altered payload but stale hash rejected.
            other = dict(loaded)
            other["n"] = 2
            target.write_text(json.dumps(other, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            with self.assertRaises(rollback.RollbackError) as cm:
                rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            self.assertIn("integrity hash mismatch", str(cm.exception).lower())
            # Restore valid file and test hardlink rejection.
            rollback.write_json_atomic(target, sealed, mode=0o600, parent_mode=None)
            self.assertEqual(rollback.load_restore_evidence_file(target, expected_dir=evidence_dir), sealed)
            try:
                hardlink = tmp / "evidence-hardlink.json"
                os.link(target, hardlink)
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
                self.assertIn("hardlink", str(cm.exception).lower())
            finally:
                if (tmp / "evidence-hardlink.json").exists():
                    (tmp / "evidence-hardlink.json").unlink()
            # Symlink evidence path rejected (metadata simulation where symlink creation unavailable).
            real_lstat = Path.lstat

            def symlink_lstat(self, _target=str(target)):
                if str(self) == _target:
                    return SimpleNamespace(
                        st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=1, st_ino=2, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                return real_lstat(self)

            with mock.patch.object(Path, "lstat", symlink_lstat):
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback.load_restore_evidence_file(target, expected_dir=evidence_dir)
            self.assertIn("symlink", str(cm.exception).lower())
            # POSIX ownership/mode enforcement logic (simulated on Windows as well).
            dir_real_lstat = evidence_dir.lstat()
            bad_uid_st = SimpleNamespace(
                st_mode=stat_mode_dir(0o40700), st_uid=99999, st_gid=0, st_nlink=2,
                st_dev=dir_real_lstat.st_dev, st_ino=dir_real_lstat.st_ino,
            )
            bad_mode_st = SimpleNamespace(
                st_mode=stat_mode_dir(0o40777), st_uid=os.geteuid() if hasattr(os, "geteuid") else 0,
                st_gid=0, st_nlink=2, st_dev=dir_real_lstat.st_dev, st_ino=dir_real_lstat.st_ino,
            )
            with mock.patch.object(rollback.os, "name", "posix"), \
                 mock.patch.object(rollback.os, "geteuid", lambda: 0, create=True), \
                 mock.patch.object(Path, "lstat", lambda self: bad_uid_st), \
                 mock.patch.object(Path, "is_symlink", lambda self: False), \
                 mock.patch.object(Path, "exists", lambda self: True), \
                 mock.patch.object(Path, "is_dir", lambda self: True):
                with mock.patch.object(rollback.os, "chmod", lambda *a, **k: None):
                    with self.assertRaises(rollback.RollbackError) as cm:
                        rollback._ensure_restore_evidence_directory(evidence_dir)
                self.assertIn("ownership mismatch", str(cm.exception).lower())
            with mock.patch.object(rollback.os, "name", "posix"), \
                 mock.patch.object(rollback.os, "geteuid", lambda: 0, create=True), \
                 mock.patch.object(Path, "lstat", lambda self: bad_mode_st), \
                 mock.patch.object(Path, "is_symlink", lambda self: False), \
                 mock.patch.object(Path, "exists", lambda self: True), \
                 mock.patch.object(Path, "is_dir", lambda self: True):
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback._ensure_restore_evidence_directory(evidence_dir)
                self.assertIn("group/world writable", str(cm.exception).lower())
            # Evidence dir symlink rejected.
            with mock.patch.object(Path, "is_symlink", lambda self, _d=evidence_dir: True if Path(self) == _d else False):
                with self.assertRaises(rollback.RollbackError) as cm:
                    rollback._ensure_restore_evidence_directory(evidence_dir)
            self.assertIn("symlink", str(cm.exception).lower())
            # Exclusive no-clobber collision preserves prior bytes (existing helper).
            first = dict(sealed)
            prior = evidence_dir / "restore-collision.json"
            rollback._write_restore_evidence_file(prior, first, evidence_dir=evidence_dir, exclusive=True)
            prior_bytes = prior.read_bytes()
            with self.assertRaises(FileExistsError):
                rollback._write_restore_evidence_file(
                    prior, {"result": "FAIL"}, evidence_dir=evidence_dir, exclusive=True
                )
            self.assertEqual(prior.read_bytes(), prior_bytes)

    def test_remediation_manifest_loader_hardening_symlink_hardlink_replacement_ancestor(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                mod = env.mod
                manifest_path = env.manifest_path
                manifest_sha = hashlib.sha256(env.manifest_bytes).hexdigest()
                loaded = mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertEqual(loaded["manifest"]["project"], PROJECT)
                # Hash mismatch rejected.
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256="0" * 64)
                self.assertIn("sha-256", str(cm.exception).lower())
                # Wrong owner / writable mode rejected via metadata wrapper.
                original_lstat = mod._trusted_lstat

                def lstat_with_mode(path, mode, uid=0):
                    if Path(path) == manifest_path:
                        real = original_lstat(path)
                        return SimpleNamespace(
                            st_mode=mode, st_uid=uid, st_gid=0, st_nlink=real.st_nlink,
                            st_dev=real.st_dev, st_ino=real.st_ino, st_size=real.st_size,
                            st_mtime_ns=real.st_mtime_ns, st_atime_ns=real.st_atime_ns,
                        )
                    return original_lstat(path)

                mod._trusted_lstat = lambda path: lstat_with_mode(path, 0o100644, uid=1000)
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("root-owned", str(cm.exception).lower())
                mod._trusted_lstat = lambda path: lstat_with_mode(path, 0o100646)
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("group/world writable", str(cm.exception).lower())
                mod._trusted_lstat = lambda path: lstat_with_mode(path, 0o120777)
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("non-symlink", str(cm.exception).lower())
                mod._trusted_lstat = original_lstat
                # Ancestor symlink rejected.
                ancestor = manifest_path.parent.parent

                def ancestor_symlink(path):
                    if Path(path) == ancestor:
                        return SimpleNamespace(st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
                    return original_lstat(path)

                mod._trusted_lstat = ancestor_symlink
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("ancestor", str(cm.exception).lower())
                mod._trusted_lstat = original_lstat
                # Hardlink to manifest rejected.
                hardlink = tmp / "manifest-hardlink.json"
                try:
                    os.link(manifest_path, hardlink)
                    with self.assertRaises(mod.AdapterError) as cm:
                        mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                    self.assertIn("hardlink", str(cm.exception).lower())
                finally:
                    if hardlink.exists():
                        hardlink.unlink()
                # Identity change between lstat and open/fstat rejected (race simulation).
                original_fstat = mod._safe_fstat

                def identity_race_fstat(fd):
                    real = original_fstat(fd)
                    real.st_ino = real.st_ino + 1
                    return real

                mod._safe_fstat = identity_race_fstat
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("identity changed", str(cm.exception).lower())
                mod._safe_fstat = original_fstat
                # Path replacement between validation and open rejected by identity check.
                original_open = mod._safe_open_fd
                replaced = {"done": False}

                def replacing_open(path):
                    if not replaced["done"] and Path(path) == manifest_path:
                        replaced["done"] = True
                        alternate = tmp / "manifest-replacement.json"
                        alternate.write_bytes(
                            (json.dumps(manifest_v2(manifest_entries()), indent=0) + "\n").encode("utf-8")
                        )
                        os.replace(alternate, manifest_path)
                    return original_open(path)

                mod._safe_open_fd = replacing_open
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_target_manifest_trusted(expected_sha256=manifest_sha)
                self.assertIn("identity changed", str(cm.exception).lower())
                mod._safe_open_fd = original_open
                # No check-then-reopen pattern remains in manifest loader source.
                adapter_source = (SCRIPT_PATH.parent / "quiescence-host-adapter.py").read_text(encoding="utf-8")
                start = adapter_source.index("def _load_target_manifest_trusted")
                end = adapter_source.index("def _manifest_role_entry", start)
                body = adapter_source[start:end]
                self.assertIn("_read_verified_fixed_file_bytes", body)
                self.assertNotIn(".read_bytes()", body)
                self.assertNotIn("path.read_text", body)

    def test_remediation_actual_gate_restoration_failure_preserves_recovery_required(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                first_gate_name = Path(env.gate_paths[0]).name
                backup = env.mod.GATES_DIR / (first_gate_name + ".orig")

                def corrupt_gate_backup_after_up(_env):
                    backup.write_bytes(b"tampered-gate-backup-content\n")

                with contextlib.ExitStack() as stack:
                    self._install_actual_restore_runtime(
                        env, stack, on_up=corrupt_gate_backup_after_up
                    )
                    with self.assertRaises(rollback.RollbackError):
                        rollback.cmd_restore(env.args)
                state = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertFalse((tmp / "evidence" / "last-restore.json").exists())
                ev_files = list((tmp / "evidence").glob("restore-*.json"))
                self.assertTrue(ev_files)
                evidence = rollback.load_restore_evidence_file(
                    ev_files[0], expected_dir=tmp / "evidence"
                )
                self.assertEqual(evidence["result"], "FAIL")
                self.assertTrue(evidence["post_restore_verified"])
                self.assertEqual(evidence["failure_phase"], "post_rollback_verified_release_pending")
                self.assertTrue((tmp / "quiescence" / "control.json").exists())
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())
                self.assertEqual(backup.read_bytes(), b"tampered-gate-backup-content\n")
                # Explicit recovery using actual adapter fails closed on tampered backup.
                recover_args = SimpleNamespace(
                    project=PROJECT,
                    state_dir=str(tmp),
                    acquisition_id=state["acquisition_id"],
                    confirm=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                )
                with self.assertRaises((rollback.QuiescenceError, rollback.RollbackError)):
                    rollback.cmd_recover(recover_args)
                retained = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(retained["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertTrue((tmp / "quiescence" / "control.json").exists())

    def test_residual_gate_path_traversal_outside_allowlist_rejected_zero_side_effects(self):
        def run_case(label, gates_fn, expected_substring, *, use_valid_request=False, mutate_env=None):
            with tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                with self._actual_env(tmp) as env:
                    before = {logical: Path(logical).read_bytes() for logical in env.gate_paths}
                    entry = env.target_entry
                    request = None
                    if use_valid_request:
                        request = rollback.build_restore_quiescence_context(
                            PROJECT, env.manifest_path, entry
                        )
                        if mutate_env is not None:
                            mutate_env(env, tmp)
                    with mock.patch.object(
                        rollback, "docker_capture", side_effect=AssertionError("no helper Docker capture on gate rejection")
                    ), mock.patch.object(
                        rollback, "docker_check", side_effect=AssertionError("no helper Docker check on gate rejection")
                    ), mock.patch.object(
                        rollback, "compose_command", side_effect=AssertionError("no Compose command on gate rejection")
                    ), mock.patch.object(
                        rollback, "require_valid_coolify_config", side_effect=AssertionError("no config read on gate rejection")
                    ), mock.patch.object(
                        rollback, "evaluate_manifest_entry", side_effect=AssertionError("no image evaluation on gate rejection")
                    ):
                        with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                            if request is not None:
                                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                                manager.acquire(request)
                            else:
                                gates = gates_fn(env)
                                req = rollback.make_quiescence_context(
                                    project=PROJECT,
                                    role=entry["role"],
                                    deployment_id=entry["deployment_id"],
                                    commit=entry["commit"],
                                    manifest_sha256=hashlib.sha256(env.manifest_bytes).hexdigest(),
                                    protected_images={
                                        svc: {
                                            "ref": entry["services"][svc]["retained_ref"],
                                            "image_id": entry["services"][svc]["image_id"],
                                        }
                                        for svc in rollback.ROLLBACK_SERVICES
                                    },
                                    expected_host_gates=gates,
                                    target_aware_contract_version=2,
                                )
                                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                                manager.acquire(req)
                    self.assertIn(expected_substring, str(cm.exception).lower(), f"{label}: {cm.exception}")
                    self.assertFalse((tmp / "quiescence" / "state.json").exists())
                    self.assertFalse((tmp / "quiescence" / "control.json").exists())
                    self.assertFalse((tmp / "quiescence" / "owner.lock").exists())
                    self.assertFalse((tmp / "override.yml").exists())
                    self.assertFalse((tmp / "evidence").exists())
                    self.assertEqual(env.state["calls"], [])
                    for logical, original in before.items():
                        self.assertEqual(Path(logical).read_bytes(), original)
                    if (tmp / "quiescence" / "gates").exists():
                        self.assertEqual(
                            [p.name for p in (tmp / "quiescence" / "gates").iterdir() if p.name.endswith(".orig")],
                            [],
                        )

        run_case(
            "relative-traversal",
            lambda env: ["../etc/cron.d/courtzon-rollback-sync"],
            "gate path",
        )
        run_case(
            "parent-directory-substitution",
            lambda env: ["/etc/cron.d/../courtzon-rollback-sync"],
            "gate path",
        )
        run_case(
            "absolute-outside-approved-directory",
            lambda env: ["/tmp/courtzon-rollback-sync"],
            "cleanup gate set",
        )
        run_case(
            "unexpected-path-components",
            lambda env: [
                f"{env.gate_paths[0].rsplit('/', 1)[0]}/unexpected/"
                f"{env.gate_paths[0].rsplit('/', 1)[1]}"
            ],
            "cleanup gate set",
        )
        run_case(
            "alternate-gate-identity",
            lambda env: [f"{env.gate_paths[0].rsplit('/', 1)[0]}/alternate-gate"],
            "cleanup gate set",
        )
        run_case(
            "duplicated-gate-identity",
            lambda env: list(env.gate_paths) + [env.gate_paths[0]],
            "duplicate expected host gate path",
        )

        def symlink_gate_metadata(env, tmp):
            original = env.mod._trusted_lstat
            target = str(Path(env.gate_paths[0]))

            def fake(path):
                if str(Path(path)) == target or Path(path) == Path(target):
                    return SimpleNamespace(
                        st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=1, st_ino=999, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                return original(path)

            env.mod._trusted_lstat = fake

        run_case(
            "symlink-based-escape-metadata",
            lambda env: list(env.gate_paths),
            "non-symlink",
            use_valid_request=True,
            mutate_env=symlink_gate_metadata,
        )

    def test_residual_gate_replacement_after_preflight_detected_before_mutation(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                original_preflight = env.mod.ProductionHostControlAdapter.preflight_target
                observed = {}
                original_gate_bytes = {logical: Path(logical).read_bytes() for logical in env.gate_paths}

                def replace_gate_after_preflight(self, context, host_identity):
                    descriptor = original_preflight(self, context, host_identity)
                    gate = Path(env.gate_paths[0])
                    identity = env.mod._verify_gate_original_file(env.gate_paths[0])
                    original_bytes = gate.read_bytes()
                    st = gate.lstat()
                    changed = bytearray(original_bytes)
                    changed[0] = (changed[0] + 1) % 256
                    gate.write_bytes(bytes(changed))
                    try:
                        os.utime(gate, ns=(getattr(st, "st_atime_ns", 0), getattr(st, "st_mtime_ns", 0)))
                    except OSError:
                        pass
                    observed["descriptor"] = copy.deepcopy(descriptor)
                    observed["identity"] = copy.deepcopy(identity)
                    observed["original_bytes"] = original_bytes
                    observed["replacement_bytes"] = bytes(changed)
                    observed["initial_gate_bytes"] = copy.deepcopy(original_gate_bytes)
                    return descriptor

                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, env.target_entry
                )
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                with mock.patch.object(
                    env.mod.ProductionHostControlAdapter,
                    "preflight_target",
                    replace_gate_after_preflight,
                ), mock.patch.object(
                    rollback, "docker_capture", side_effect=AssertionError("no helper Docker capture")
                ), mock.patch.object(
                    rollback, "compose_command", side_effect=AssertionError("no Compose command")
                ):
                    with self.assertRaises(rollback.QuiescenceError) as cm:
                        manager.acquire(request)
                message = str(cm.exception).lower()
                self.assertIn("gate", message)
                state = store.load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertIn("gate", state.get("recovery_reason", "").lower())
                self.assertIn("acquiring", state.get("recovery_reason", "").lower())
                last_transition = state.get("transition_history", [])[-1]
                self.assertEqual(last_transition["to"], rollback.QUIESCENCE_STATE_RECOVERY_REQUIRED)
                self.assertIn("gate", last_transition["reason"].lower())
                self.assertEqual(
                    state["context"]["target_descriptor"], observed["descriptor"]
                )
                self.assertEqual(
                    state["context"]["target_descriptor"]["acquisition_id"],
                    state["acquisition_id"],
                )
                self.assertEqual(
                    observed["descriptor"]["cleanup_gate_set"]["gate_set_sha256"],
                    env.gate_set_sha,
                )
                self.assertEqual(
                    observed["identity"]["sha256"],
                    env.gate_specs[env.gate_paths[0]]["sha256"],
                )
                self.assertNotEqual(
                    hashlib.sha256(observed["replacement_bytes"]).hexdigest(),
                    observed["identity"]["sha256"],
                )
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                evidence_dir = tmp / "quiescence" / "evidence"
                if evidence_dir.exists():
                    self.assertFalse(
                        any(
                            p.name.startswith("restore-") or p.name == "last-restore.json"
                            for p in evidence_dir.iterdir()
                        )
                    )
                gate_backups = []
                gates_dir = tmp / "quiescence" / "gates"
                if gates_dir.exists():
                    gate_backups = [p for p in gates_dir.iterdir() if p.name.endswith(".orig")]
                self.assertEqual(gate_backups, [])
                for idx, logical in enumerate(env.gate_paths):
                    if idx == 0:
                        self.assertEqual(Path(logical).read_bytes(), observed["replacement_bytes"])
                    else:
                        self.assertEqual(Path(logical).read_bytes(), observed["initial_gate_bytes"][logical])
                mutating = [
                    call for call in env.state["calls"]
                    if call and call[0] in ("stop", "start", "update", "run", "rm", "rmi", "compose")
                ]
                self.assertEqual(mutating, [])

    def test_residual_descriptor_lifecycle_provenance_rejections_no_side_effects(self):
        def reseal(descriptor):
            descriptor = copy.deepcopy(descriptor)
            descriptor.pop("evidence_hash", None)
            return rollback.seal_quiescence_evidence(descriptor)

        def assert_descriptor_rejected(label, forge_fn, expected_substring, *, bind_acquisition=True):
            with tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                with self._actual_env(tmp) as env:
                    _attached, base_descriptor = self._actual_context_and_descriptor(env)
                    env.state["calls"].clear()
                    forged = forge_fn(env, base_descriptor)
                    gates_before = {logical: Path(logical).read_bytes() for logical in env.gate_paths}

                    def forged_preflight(self, context, host_identity):
                        bound = copy.deepcopy(forged)
                        if bind_acquisition:
                            q = context.get("quiescence") or {}
                            bound["acquisition_id"] = q.get("acquisition_id")
                            bound = reseal(bound)
                        return bound

                    with mock.patch.object(
                        env.mod.ProductionHostControlAdapter,
                        "preflight_target",
                        forged_preflight,
                    ), mock.patch.object(
                        rollback, "docker_capture", side_effect=AssertionError("no helper Docker capture")
                    ), mock.patch.object(
                        rollback, "compose_command", side_effect=AssertionError("no Compose command")
                    ):
                        store = rollback.QuiescenceStateStore(tmp / "quiescence")
                        manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                        request = rollback.build_restore_quiescence_context(
                            PROJECT, env.manifest_path, env.target_entry
                        )
                        with self.assertRaises(rollback.QuiescenceError) as cm:
                            manager.acquire(request)
                    self.assertIn(expected_substring, str(cm.exception).lower(), f"{label}: {cm.exception}")
                    self.assertFalse((tmp / "quiescence" / "state.json").exists())
                    self.assertFalse((tmp / "quiescence" / "control.json").exists())
                    self.assertFalse((tmp / "quiescence" / "owner.lock").exists())
                    self.assertFalse((tmp / "override.yml").exists())
                    self.assertFalse((tmp / "evidence").exists())
                    self.assertEqual(env.state["calls"], [])
                    for logical, original in gates_before.items():
                        self.assertEqual(Path(logical).read_bytes(), original)
                    if (tmp / "quiescence" / "gates").exists():
                        self.assertEqual(
                            [p.name for p in (tmp / "quiescence" / "gates").iterdir() if p.name.endswith(".orig")],
                            [],
                        )

        def wrong_host(env, base):
            d = copy.deepcopy(base)
            d["host_identity"]["hostname"] = "wrong-host.example"
            return reseal(d)

        def wrong_project(env, base):
            d = copy.deepcopy(base)
            new_project = "other_project"
            commit = d["selected_target"]["commit"]
            d["project"] = new_project
            for svc in ("frontend", "backend"):
                d["selected_target"]["source_images"][svc]["source_ref"] = f"{new_project}_{svc}:{commit}"
                old_ref = d["selected_target"]["protected_images"][svc]["ref"]
                suffix = old_ref.split(":", 1)[1]
                new_ref = f"{new_project}_{svc}:{suffix}"
                d["selected_target"]["protected_images"][svc]["ref"] = new_ref
                d["selected_target"]["expected_transition"][svc]["to_config_image"] = new_ref
            return reseal(d)

        def wrong_transition(env, base):
            d = copy.deepcopy(base)
            alternate = env.entries[2]
            for svc in ("frontend", "backend"):
                alt_item = alternate["services"][svc]
                d["selected_target"]["source_images"][svc]["image_id"] = alt_item["image_id"]
                d["selected_target"]["protected_images"][svc] = {
                    "ref": alt_item["retained_ref"],
                    "image_id": alt_item["image_id"],
                }
                d["selected_target"]["expected_transition"][svc]["to_config_image"] = alt_item["retained_ref"]
                d["selected_target"]["expected_transition"][svc]["to_image_id"] = alt_item["image_id"]
            return reseal(d)

        def wrong_gate_set(env, base):
            d = copy.deepcopy(base)
            d["cleanup_gate_set"]["gate_set_sha256"] = "0" * 64
            return reseal(d)

        def replayed_or_other_acquisition(env, base):
            d = copy.deepcopy(base)
            d["acquisition_id"] = "acq-" + "1" * 32
            return reseal(d)

        assert_descriptor_rejected("wrong-host", wrong_host, "host identity")
        assert_descriptor_rejected("wrong-project", wrong_project, "does not match quiescence context fields")
        assert_descriptor_rejected("wrong-target-transition", wrong_transition, "does not match quiescence context fields")
        assert_descriptor_rejected("wrong-gate-set-identity", wrong_gate_set, "gate set")
        assert_descriptor_rejected(
            "replayed-or-other-acquisition",
            replayed_or_other_acquisition,
            "acquisition_id",
            bind_acquisition=False,
        )

        # Public factory rejection + caller-supplied descriptor substitution + missing provenance.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                context, descriptor = self._actual_context_and_descriptor(env)
                env.state["calls"].clear()
                gates_before = {logical: Path(logical).read_bytes() for logical in env.gate_paths}
                entry = env.target_entry
                with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                    rollback.make_quiescence_context(
                        project=PROJECT,
                        role=entry["role"],
                        deployment_id=entry["deployment_id"],
                        commit=entry["commit"],
                        manifest_sha256=hashlib.sha256(env.manifest_bytes).hexdigest(),
                        protected_images={
                            svc: {
                                "ref": entry["services"][svc]["retained_ref"],
                                "image_id": entry["services"][svc]["image_id"],
                            }
                            for svc in rollback.ROLLBACK_SERVICES
                        },
                        expected_host_gates=list(env.gate_paths),
                        target_descriptor=descriptor,
                        target_aware_contract_version=2,
                    )
                self.assertIn("caller-supplied target descriptor rejected by public", str(cm.exception).lower())
                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, entry
                )
                forged_request = copy.deepcopy(request)
                forged_request["target_descriptor"] = copy.deepcopy(descriptor)
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                with self.assertRaises(rollback.QuiescenceConfigError) as cm2:
                    manager.acquire(forged_request)
                self.assertIn("caller-supplied target descriptor rejected during acquisition", str(cm2.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertEqual(env.state["calls"], [])
                for logical, original in gates_before.items():
                    self.assertEqual(Path(logical).read_bytes(), original)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                env.state["calls"].clear()
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, env.target_entry
                )
                with mock.patch.object(
                    env.mod.ProductionHostControlAdapter,
                    "preflight_target",
                    return_value=None,
                ), mock.patch.object(
                    rollback, "docker_capture", side_effect=AssertionError("no helper Docker capture")
                ), mock.patch.object(
                    rollback, "compose_command", side_effect=AssertionError("no Compose command")
                ):
                    with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                        manager.acquire(request)
                self.assertIn("descriptor-less path rejected", str(cm.exception).lower())
                self.assertFalse((tmp / "quiescence" / "state.json").exists())
                self.assertFalse((tmp / "quiescence" / "owner.lock").exists())
                self.assertEqual(env.state["calls"], [])
                with self.assertRaises(rollback.QuiescenceNotHeldError):
                    manager.restore_quiescence_context_from_lease(
                        {"context": request, "acquisition_id": "acq-" + "a" * 32,
                         "host_identity": env.state["host"], "owner": QUIESCENCE_OWNER,
                         "manager_instance_id": "forged-instance"}
                    )
                self.assertFalse((tmp / "quiescence" / "state.json").exists())

        # Altered provenance after acquisition is rejected without state/gate/evidence side effects.
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                manager, lease, context = self._acquire_actual(env, tmp)
                state_path = tmp / "quiescence" / "state.json"
                control_path = tmp / "quiescence" / "control.json"
                state_before = state_path.read_bytes()
                control_before = control_path.read_bytes()
                calls_before = copy.deepcopy(env.state["calls"])
                altered_lease = copy.deepcopy(lease)
                altered_descriptor = copy.deepcopy(
                    altered_lease["context"]["target_descriptor"]
                )
                altered_descriptor["acquisition_id"] = "acq-" + "b" * 32
                altered_descriptor.pop("evidence_hash", None)
                altered_descriptor = rollback.seal_quiescence_evidence(altered_descriptor)
                altered_lease["context"]["target_descriptor"] = altered_descriptor
                with self.assertRaises(rollback.QuiescenceOwnershipError) as cm:
                    manager.restore_quiescence_context_from_lease(altered_lease)
                self.assertIn("context", str(cm.exception).lower())
                with self.assertRaises(rollback.QuiescenceOwnershipError):
                    manager.verify_held_for_rollback(altered_lease)
                self.assertEqual(state_path.read_bytes(), state_before)
                self.assertEqual(control_path.read_bytes(), control_before)
                self.assertEqual(env.state["calls"], calls_before)
                current = rollback.QuiescenceStateStore(tmp / "quiescence").load_state()
                self.assertEqual(current["state"], rollback.QUIESCENCE_STATE_HELD)
                for logical in env.gate_paths:
                    self.assertFalse(Path(logical).exists())
                    self.assertTrue((tmp / "quiescence" / "gates" / (Path(logical).name + ".orig")).is_file())

    def test_residual_interrupted_acquisition_actual_compensation_restores_original_state(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                gates_before = {logical: Path(logical).read_bytes() for logical in env.gate_paths}
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, env.target_entry
                )
                with mock.patch.object(
                    env.mod,
                    "_docker_stop_coolify",
                    side_effect=env.mod.AdapterError("synthetic stop failure after gating"),
                ):
                    with self.assertRaises(rollback.QuiescenceError) as cm:
                        manager.acquire(request)
                self.assertIn("synthetic stop failure", str(cm.exception).lower())
                state = store.load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_FAILED)
                self.assertTrue(state.get("release", {}).get("partial_acquisition_compensated"))
                self.assertEqual(
                    state.get("release", {}).get("failed_state"),
                    rollback.QUIESCENCE_STATE_ACQUIRING,
                )
                self.assertFalse((tmp / "quiescence" / "control.json").exists())
                for logical, original in gates_before.items():
                    self.assertEqual(Path(logical).read_bytes(), original)
                    backup = tmp / "quiescence" / "gates" / (Path(logical).name + ".orig")
                    self.assertFalse(backup.exists())
                coolify = env.state["containers"][env.mod.EXPECTED_COOLIFY_CONTAINER_ID]
                self.assertEqual(coolify["status"], "running")
                self.assertTrue(coolify["running"])
                self.assertEqual(coolify["restart_policy"], env.mod.ORIGINAL_COOLIFY_RESTART_POLICY)
                archive_files = list((tmp / "quiescence" / "evidence").glob("stage3-control-*.json"))
                self.assertEqual(len(archive_files), 1)
                archive = json.loads(archive_files[0].read_text(encoding="utf-8"))
                self.assertEqual(archive["phase"], "compensated")
                self.assertFalse((tmp / "override.yml").exists())
                self.assertFalse((tmp / "evidence").exists())
                self.assertNotEqual(state["state"], rollback.QUIESCENCE_STATE_IDLE)

    def test_canonical_target_descriptor_v2_active_acquisition_binding_preserved(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            with self._actual_env(tmp) as env:
                request = rollback.build_restore_quiescence_context(
                    PROJECT, env.manifest_path, env.target_entry
                )
                self.assertEqual(request["target_aware_contract_version"], 2)
                self.assertEqual(
                    request["expected_host_gates"],
                    list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
                )
                store = rollback.QuiescenceStateStore(tmp / "quiescence")
                manager = rollback.QuiescenceManager(store, env.adapter, env.verifier)
                lease = manager.acquire(request)
                context = manager.restore_quiescence_context_from_lease(lease)
                descriptor = context["target_descriptor"]
                self.assertEqual(descriptor["contract_version"], 2)
                self.assertEqual(descriptor["acquisition_id"], lease["acquisition_id"])
                self.assertEqual(descriptor["project"], PROJECT)
                self.assertEqual(
                    descriptor["cleanup_gate_set"]["paths"],
                    list(rollback.QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES),
                )
                altered = copy.deepcopy(lease)
                altered["acquisition_id"] = "acq-" + "f" * 32
                with self.assertRaises(rollback.QuiescenceOwnershipError):
                    manager.restore_quiescence_context_from_lease(altered)
                with self.assertRaises(rollback.QuiescenceOwnershipError):
                    manager.verify_held_for_rollback(altered)
                state = store.load_state()
                self.assertEqual(state["state"], rollback.QUIESCENCE_STATE_HELD)
                self.assertEqual(state["context"]["target_descriptor"], descriptor)

    def test_remediation_static_bypass_and_integration_source_checks(self):
        helper_source = SCRIPT_PATH.read_text(encoding="utf-8")
        adapter_source = (SCRIPT_PATH.parent / "quiescence-host-adapter.py").read_text(encoding="utf-8")
        # No descriptor-less target-aware restore path in restore command.
        self.assertIn(
            "quiescence_context = quiescence_manager.restore_quiescence_context_from_lease(",
            helper_source,
        )
        self.assertIn("def restore_quiescence_context_from_lease(", helper_source)
        self.assertIn("descriptor-less target-aware path rejected", helper_source)
        self.assertIn("caller-supplied target descriptor rejected during acquisition", helper_source)
        self.assertIn("caller-supplied target descriptor rejected by public quiescence context factory", helper_source)
        self.assertIn("duplicate expected host gate path rejected", helper_source)
        # Gate validation occurs before Docker/host reads in target preflight.
        start = adapter_source.index("def _build_target_descriptor")
        end = adapter_source.index("def _validate_target_descriptor_context", start)
        body = adapter_source[start:end]
        self.assertLess(body.index("_verify_all_gates_original()"), body.index("_read_host_identity()"))
        self.assertLess(body.index("_verify_all_gates_original()"), body.index("_docker_image_inspect_id("))
        self.assertIn("acquisition_id\": acquisition_id", body)
        self.assertIn("cleanup_gate_set\": _validate_expected_gate_set_constants()", body)
        # Verifier class uses bounded independent code path helpers, not producer snapshots.
        vstart = adapter_source.index("class ProductionIndependentQuiescenceVerifier")
        vend = adapter_source.index("def _load_control_metadata_optional", vstart)
        vbody = adapter_source[vstart:vend]
        self.assertIn("_verifier_snapshot_fleet_raw", vbody)
        self.assertIn("_verifier_validate_expected_transition", vbody)
        self.assertNotRegex(vbody, r"(?<!_verifier)_snapshot_fleet_raw\(")
        self.assertNotRegex(vbody, r"(?<!_verifier)_validate_target_expected_transition\(")
        self.assertNotRegex(vbody, r"(?<!_verifier)_validate_target_protected_invariants\(")
        self.assertIn("repository_logical_code_path_same_process_shared_module_and_trust_root", vbody)
        # No new CLI/env bypass flags introduced (existing Phase0 tests cover main parser).
        self.assertNotIn("COURTZON_BYPASS", helper_source)
        self.assertNotIn("SKIP_TARGET_DESCRIPTOR", helper_source)
        # Trust model explicit.
        self.assertIn("unkeyed_integrity_digest", helper_source)
        # O_NOFOLLOW/O_BINARY used by descriptor-based readers.
        self.assertIn("O_NOFOLLOW", adapter_source)
        self.assertIn("_read_verified_fixed_file_bytes", adapter_source)


class CanonicalPackageArchitectureTests(unittest.TestCase):
    """Gate 3E canonical package architecture and isolated negative matrix."""

    def _adapter_source(self, *, omit_method=None, overrides=None):
        constants = {
            "PACKAGE_FORMAT": rollback.QUIESCENCE_PACKAGE_FORMAT,
            "PACKAGE_FORMAT_VERSION": rollback.QUIESCENCE_PACKAGE_FORMAT_VERSION,
            "PACKAGE_VERSION": rollback.QUIESCENCE_PACKAGE_VERSION,
            "ADAPTER_CONTRACT_VERSION": rollback.QUIESCENCE_ADAPTER_CONTRACT_VERSION,
            "TARGET_CONTRACT_VERSION": rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION,
            "MANIFEST_SCHEMA_READ": tuple(sorted(rollback.SUPPORTED_SCHEMA_VERSIONS)),
            "MANIFEST_SCHEMA_WRITE": rollback.SCHEMA_VERSION,
            "QUIESCENCE_STATE_SCHEMA_VERSION": rollback.QUIESCENCE_STATE_SCHEMA_VERSION,
            "QUIESCENCE_EVIDENCE_SCHEMA_VERSION": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
            "SUPPORTED_COOLIFY_RUNTIME_PROFILES": rollback.QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES,
            "COOLIFY_RUNTIME_PROFILE_ID": "4.7.12",
            "COOLIFY_RUNTIME_PROFILES": {
                "4.7.12": {
                    "version": "4.7.12",
                    "cleanup_semantics_verified": True,
                }
            },
        }
        if overrides:
            constants.update(overrides)
        lines = [f"{k} = {v!r}" for k, v in constants.items()]
        lines.append("class ProductionHostControlAdapter:")
        for name in rollback.QUIESCENCE_CONTROL_ADAPTER_REQUIRED_METHODS:
            if name == omit_method:
                continue
            lines.append(f"    def {name}(self, *args, **kwargs):\n        return None")
        lines.append("class ProductionIndependentQuiescenceVerifier:")
        for name in rollback.QUIESCENCE_VERIFIER_REQUIRED_METHODS:
            lines.append(f"    def {name}(self, *args, **kwargs):\n        return None")
        return ("\n".join(lines) + "\n").encode("utf-8")

    def _fixture(self, tmp: Path, *, adapter_source: bytes | None = None, manifest_mutator=None):
        helper_bytes = SCRIPT_PATH.read_bytes()
        helper_file = tmp / "courtzon-rollback"
        library_file = tmp / "rollback-release.py"
        adapter_file = tmp / "courtzon-quiescence"
        manifest_path = tmp / "package-manifest.json"
        helper_file.write_bytes(helper_bytes)
        library_file.write_bytes(helper_bytes)
        adapter_file.write_bytes(adapter_source if adapter_source is not None else self._adapter_source())
        manifest = rollback.build_quiescence_package_manifest(
            helper_bytes,
            adapter_file.read_bytes(),
            helper_path=helper_file,
            library_path=library_file,
            adapter_path=adapter_file,
        )
        if manifest_mutator is not None:
            manifest_mutator(manifest)
        manifest_path.write_bytes((json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8"))
        return SimpleNamespace(
            tmp=tmp,
            helper=helper_file,
            library=library_file,
            adapter=adapter_file,
            manifest_path=manifest_path,
            manifest=manifest,
        )

    @contextlib.contextmanager
    def _patched_package_paths(self, fx):
        trusted = {fx.helper, fx.library, fx.adapter, fx.manifest_path}
        root_dir = SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
        real_lstat = Path.lstat

        def fake_lstat(path):
            p = Path(path)
            if p in trusted:
                real = real_lstat(p)
                return SimpleNamespace(
                    st_mode=0o100644, st_uid=0, st_gid=0,
                    st_nlink=getattr(real, "st_nlink", 1),
                    st_dev=getattr(real, "st_dev", 1),
                    st_ino=getattr(real, "st_ino", 2),
                    st_size=getattr(real, "st_size", 0),
                    st_mtime_ns=getattr(real, "st_mtime_ns", 0),
                    st_atime_ns=getattr(real, "st_atime_ns", 0),
                )
            try:
                real = real_lstat(p)
            except OSError:
                return root_dir
            if p.is_dir():
                return SimpleNamespace(
                    st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                    st_dev=getattr(real, "st_dev", 1), st_ino=getattr(real, "st_ino", 1),
                )
            return SimpleNamespace(
                st_mode=0o100644, st_uid=0, st_gid=0,
                st_nlink=getattr(real, "st_nlink", 1),
                st_dev=getattr(real, "st_dev", 1), st_ino=getattr(real, "st_ino", 1),
            )

        def fake_fstat(fd):
            real = os.fstat(fd)
            return SimpleNamespace(
                st_mode=0o100644, st_uid=0, st_gid=0,
                st_nlink=getattr(real, "st_nlink", 1),
                st_dev=getattr(real, "st_dev", 1),
                st_ino=getattr(real, "st_ino", 1),
                st_size=getattr(real, "st_size", 0),
            )

        patches = [
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_HELPER_PATH", fx.helper),
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_LIBRARY_PATH", fx.library),
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_ADAPTER_PATH", fx.adapter),
            mock.patch.object(rollback, "PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH", fx.manifest_path),
            mock.patch.object(rollback, "__file__", str(fx.helper)),
            mock.patch.object(rollback, "_safe_lstat", side_effect=fake_lstat),
            mock.patch.object(rollback, "_safe_fstat", side_effect=fake_fstat),
            mock.patch.object(rollback, "docker_capture", side_effect=AssertionError("no helper Docker capture")),
            mock.patch.object(rollback, "docker_check", side_effect=AssertionError("no helper Docker check")),
            mock.patch.object(rollback, "compose_command", side_effect=AssertionError("no Compose command")),
            mock.patch.object(rollback, "write_json_atomic", side_effect=AssertionError("no manifest/evidence write")),
            mock.patch.object(rollback, "write_text_atomic_safe", side_effect=AssertionError("no override write")),
        ]
        with contextlib.ExitStack() as stack:
            for p in patches:
                stack.enter_context(p)
            yield fx

    def _assert_no_side_effects(self, tmp: Path):
        self.assertFalse((tmp / "quiescence").exists())
        self.assertFalse((tmp / "override.yml").exists())
        self.assertFalse((tmp / "evidence").exists())
        self.assertFalse((tmp / ".courtzon-rollback.lock").exists())

    def _assert_loader_rejects(self, fx, substring, *, use_custom_lstat=None, allow_artifact_mutation=False):
        before_package_bytes = {
            path: Path(path).read_bytes()
            for path in (fx.helper, fx.library, fx.adapter, fx.manifest_path)
            if Path(path).exists()
        }
        with self._patched_package_paths(fx) as patched:
            if use_custom_lstat is not None:
                stack = contextlib.ExitStack()
                try:
                    stack.enter_context(mock.patch.object(rollback, "_safe_lstat", side_effect=use_custom_lstat))
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._load_verified_production_quiescence_adapters()
                finally:
                    stack.close()
            else:
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                    rollback._load_verified_production_quiescence_adapters()
        self.assertIn(substring.lower(), str(cm.exception).lower())
        if not allow_artifact_mutation:
            for path, original in before_package_bytes.items():
                self.assertEqual(Path(path).read_bytes(), original)
        self._assert_no_side_effects(patched.tmp)

    def test_canonical_package_manifest_identity_reproducibility_and_staleness(self):
        helper_path = SCRIPT_PATH
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        manifest_path = SCRIPT_PATH.parent / "quiescence-package-manifest.json"
        helper_bytes = helper_path.read_bytes()
        adapter_bytes = adapter_path.read_bytes()
        manifest_bytes = manifest_path.read_bytes()
        manifest = json.loads(manifest_bytes.decode("utf-8"))
        self.assertEqual(manifest["package_format"], "courtzon-quiescence-package")
        self.assertEqual(manifest["package_version"], "3e-canonical-1")
        self.assertEqual(manifest["schema_version"], 1)
        self.assertEqual(manifest["contracts"]["adapter_contract_version"], 2)
        self.assertEqual(manifest["contracts"]["target_descriptor_contract_version"], 2)
        self.assertEqual(manifest["contracts"]["manifest_schema_read"], [1, 2])
        self.assertEqual(manifest["contracts"]["manifest_schema_write"], 2)
        self.assertEqual(manifest["contracts"]["supported_coolify_runtime_profiles"], ["4.7.12"])
        validated = rollback.validate_quiescence_package_manifest(
            manifest, helper_bytes=helper_bytes, adapter_bytes=adapter_bytes
        )
        self.assertEqual(
            validated["artifacts"]["helper"]["sha256"],
            hashlib.sha256(helper_bytes).hexdigest(),
        )
        self.assertEqual(
            validated["artifacts"]["adapter"]["sha256"],
            hashlib.sha256(adapter_bytes).hexdigest(),
        )
        self.assertEqual(
            validated["artifacts"]["helper"]["sha256"],
            validated["artifacts"]["library"]["sha256"],
        )
        regenerated = rollback.build_quiescence_package_manifest_bytes(helper_bytes, adapter_bytes)
        self.assertEqual(regenerated, manifest_bytes)
        self.assertEqual(regenerated, rollback.build_quiescence_package_manifest_bytes(helper_bytes, adapter_bytes))
        changed_helper = rollback.build_quiescence_package_manifest_bytes(
            helper_bytes + b"\n", adapter_bytes
        )
        changed_adapter = rollback.build_quiescence_package_manifest_bytes(
            helper_bytes, adapter_bytes + b"\n"
        )
        self.assertNotEqual(changed_helper, manifest_bytes)
        self.assertNotEqual(changed_adapter, manifest_bytes)
        self.assertNotEqual(
            json.loads(changed_helper)["artifacts"]["helper"]["sha256"],
            manifest["artifacts"]["helper"]["sha256"],
        )
        self.assertNotEqual(
            json.loads(changed_adapter)["artifacts"]["adapter"]["sha256"],
            manifest["artifacts"]["adapter"]["sha256"],
        )
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback.validate_quiescence_package_manifest(
                manifest, helper_bytes=helper_bytes + b"\n"
            )
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback.validate_quiescence_package_manifest(
                manifest, adapter_bytes=adapter_bytes + b"\n"
            )

    def test_canonical_loader_accepts_exact_package_and_rejects_partial_missing(self):
        import itertools
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            with self._patched_package_paths(fx):
                pair = rollback._load_verified_production_quiescence_adapters()
                self.assertEqual(len(pair), 2)
                self.assertIsNot(pair[0], pair[1])
                self.assertTrue(pair[0]._courtzon_verified_production_artifact)
                self.assertTrue(pair[1]._courtzon_verified_production_artifact)
            self._assert_no_side_effects(tmp)
        roles = ("helper", "library", "adapter", "manifest_path")
        for missing_count in (1, 2):
            for missing_roles in itertools.combinations(roles, missing_count):
                with self.subTest(missing=missing_roles), tempfile.TemporaryDirectory() as td:
                    fx = self._fixture(Path(td))
                    for role in missing_roles:
                        Path(getattr(fx, role)).unlink()
                    self._assert_loader_rejects(fx, "incomplete")

    def test_canonical_loader_hash_metadata_and_replacement_rejections(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            fx.adapter.write_bytes(fx.adapter.read_bytes() + b"\n# altered\n")
            self._assert_loader_rejects(fx, "hash mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            fx.library.write_bytes(fx.library.read_bytes() + b"\n# altered\n")
            self._assert_loader_rejects(fx, "hash mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            fx.helper.write_bytes(fx.helper.read_bytes() + b"\n# altered\n")
            self._assert_loader_rejects(fx, "hash mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, manifest_mutator=lambda m: m.update(package_format="wrong-package"))
            self._assert_loader_rejects(fx, "package_format")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, manifest_mutator=lambda m: m["contracts"].update(adapter_contract_version=1))
            self._assert_loader_rejects(fx, "contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, manifest_mutator=lambda m: m["contracts"].update(target_descriptor_contract_version=1))
            self._assert_loader_rejects(fx, "contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, manifest_mutator=lambda m: m["artifacts"]["library"].update(sha256="0" * 64))
            self._assert_loader_rejects(fx, "identity differs")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            # Reject symlink metadata.
            trusted = {fx.helper, fx.library, fx.adapter, fx.manifest_path}
            base_lstat = None
            with self._patched_package_paths(fx):
                pass
            original_lstat = Path.lstat
            def symlink_lstat(path):
                p = Path(path)
                real = original_lstat(p)
                if p == fx.adapter:
                    return SimpleNamespace(st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                if p in trusted:
                    return SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                if p.is_dir():
                    return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
                return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
            self._assert_loader_rejects(fx, "non-symlink", use_custom_lstat=symlink_lstat)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            original_lstat = Path.lstat
            trusted = {fx.helper, fx.library, fx.adapter, fx.manifest_path}
            def owner_lstat(path):
                p = Path(path)
                real = original_lstat(p)
                if p == fx.adapter:
                    return SimpleNamespace(st_mode=0o100644, st_uid=1000, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                if p in trusted:
                    return SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
            self._assert_loader_rejects(fx, "root-owned", use_custom_lstat=owner_lstat)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            original_lstat = Path.lstat
            trusted = {fx.helper, fx.library, fx.adapter, fx.manifest_path}
            def mode_lstat(path):
                p = Path(path)
                real = original_lstat(p)
                if p == fx.adapter:
                    return SimpleNamespace(st_mode=0o100666, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                if p in trusted:
                    return SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
            self._assert_loader_rejects(fx, "group/world writable", use_custom_lstat=mode_lstat)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            os.link(fx.adapter, tmp / "adapter-hardlink")
            self._assert_loader_rejects(fx, "hardlink")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            original = rollback._load_quiescence_package_manifest
            def mutate_after_manifest():
                manifest = original()
                fx.adapter.write_bytes(fx.adapter.read_bytes() + b"\n# replaced after manifest\n")
                return manifest
            with mock.patch.object(rollback, "_load_quiescence_package_manifest", side_effect=mutate_after_manifest):
                self._assert_loader_rejects(fx, "hash mismatch", allow_artifact_mutation=True)

    def test_canonical_loader_contract_import_method_and_parent_rejections(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, adapter_source=b"def broken(:\n")
            self._assert_loader_rejects(fx, "failed to load")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, adapter_source=self._adapter_source(omit_method="preflight_target"))
            self._assert_loader_rejects(fx, "missing preflight_target")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, adapter_source=self._adapter_source(overrides={"PACKAGE_VERSION": "wrong-version"}))
            self._assert_loader_rejects(fx, "package contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp, adapter_source=self._adapter_source(overrides={"TARGET_CONTRACT_VERSION": 1}))
            self._assert_loader_rejects(fx, "package contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            ancestor = tmp.parent
            original_lstat = Path.lstat
            trusted = {fx.helper, fx.library, fx.adapter, fx.manifest_path}
            def ancestor_lstat(path):
                p = Path(path)
                if p == ancestor or str(p) == str(ancestor):
                    return SimpleNamespace(st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
                try:
                    real = original_lstat(p)
                except OSError:
                    return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=1, st_ino=1)
                if p in trusted:
                    return SimpleNamespace(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1, st_dev=real.st_dev, st_ino=real.st_ino)
                return SimpleNamespace(st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2, st_dev=real.st_dev, st_ino=real.st_ino)
            self._assert_loader_rejects(fx, "ancestor", use_custom_lstat=ancestor_lstat)

    def test_manifest_schema1_read_only_schema2_write_and_downgrade_prevention(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            v1_path = tmp / "manifest-v1.json"
            v1_bytes = (json.dumps(manifest_v1(entries), indent=2, sort_keys=True) + "\n").encode("utf-8")
            v1_path.write_bytes(v1_bytes)
            loaded = rollback.load_manifest(v1_path, expected_project=PROJECT)
            self.assertEqual(loaded["schema_version"], 1)
            with self.assertRaises(rollback.ManifestInvalidError) as cm:
                rollback.write_manifest_atomic(v1_path, loaded, expected_project=PROJECT)
            self.assertIn("read-only", str(cm.exception).lower())
            self.assertEqual(v1_path.read_bytes(), v1_bytes)
            v2_path = tmp / "manifest-v2.json"
            v2 = manifest_v2(entries)
            rollback.write_manifest_atomic(v2_path, v2, expected_project=PROJECT)
            self.assertEqual(json.loads(v2_path.read_text(encoding="utf-8"))["schema_version"], 2)
            self.assertEqual(rollback.SCHEMA_VERSION, 2)
            # An old helper that accepts only schema 1 must reject the schema-2 rewrite.
            self.assertNotEqual(v2["schema_version"], 1)
            bad = manifest_v2(entries)
            bad["schema_version"] = 3
            errors = rollback.validate_manifest_data(bad, PROJECT)
            self.assertIn("manifest_unsupported_schema", {e["code"] for e in errors})
            with self.assertRaises(rollback.ManifestInvalidError) as cm:
                rollback.assert_manifest_schema_writable({"schema_version": 1})
            self.assertIn("read-only", str(cm.exception).lower())
            self.assertIn(1, rollback.MANIFEST_READ_ONLY_SCHEMAS)
            self.assertNotIn(1, rollback.MANIFEST_WRITABLE_SCHEMAS)

    def test_target_descriptor_v2_contract_and_public_factory_rejection(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        spec = importlib.util.spec_from_file_location("canonical_adapter_contract_check", adapter_path)
        adapter = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(adapter)
        self.assertEqual(rollback.TARGET_DESCRIPTOR_CONTRACT_VERSION, 2)
        self.assertEqual(adapter.TARGET_CONTRACT_VERSION, 2)
        self.assertIn("preflight_target", rollback.QUIESCENCE_CONTROL_ADAPTER_REQUIRED_METHODS)
        self.assertTrue(callable(getattr(adapter.ProductionHostControlAdapter, "preflight_target", None)))
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_bytes(json.dumps(manifest_v2(manifest_entries())).encode("utf-8"))
            entry = manifest_entries()[1]
            request = rollback.build_restore_quiescence_context(PROJECT, manifest_path, entry)
            self.assertEqual(request["target_aware_contract_version"], 2)
            self.assertNotIn("target_descriptor", request)
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback.quiescence_target_descriptor(request)
            descriptor = {"self_consistent": True}
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback.make_quiescence_context(
                    project=PROJECT,
                    role=entry["role"],
                    deployment_id=entry["deployment_id"],
                    commit=entry["commit"],
                    manifest_sha256=hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
                    protected_images={
                        svc: {
                            "ref": entry["services"][svc]["retained_ref"],
                            "image_id": entry["services"][svc]["image_id"],
                        }
                        for svc in rollback.ROLLBACK_SERVICES
                    },
                    target_descriptor=descriptor,
                    target_aware_contract_version=2,
                )

    def test_coolify_runtime_profile_mismatch_and_unsupported_4_7_13_fails_closed(self):
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        spec = importlib.util.spec_from_file_location("canonical_adapter_runtime_check", adapter_path)
        adapter = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(adapter)
        self.assertEqual(adapter.SUPPORTED_COOLIFY_RUNTIME_PROFILES, ("4.7.12",))
        self.assertNotIn("4.7.13", adapter.COOLIFY_RUNTIME_PROFILES)
        with self.assertRaises(adapter.AdapterError) as cm:
            adapter._configured_coolify_runtime_profile("4.7.13")
        self.assertIn("unsupported coolify runtime profile", str(cm.exception).lower())
        self.assertEqual(adapter._configured_coolify_runtime_profile("4.7.12")["version"], "4.7.12")
        manifest = json.loads((SCRIPT_PATH.parent / "quiescence-package-manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["contracts"]["supported_coolify_runtime_profiles"], ["4.7.12"])
        bad = json.loads(json.dumps(manifest))
        bad["contracts"]["supported_coolify_runtime_profiles"] = ["4.7.12", "4.7.13"]
        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
            rollback.validate_quiescence_package_manifest(bad)

    def test_explicit_recovery_requires_confirmation_and_incompatible_package_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store = rollback.QuiescenceStateStore(tmp / "quiescence")
            manager = rollback.QuiescenceManager(store)
            with self.assertRaises(rollback.QuiescenceRecoveryError) as cm:
                manager.explicit_recovery(
                    acquisition_id="acq-" + "a" * 32,
                    confirmation="wrong-confirmation",
                    operator_identity="operator:test",
                    project=PROJECT,
                    allow_idempotent_idle=True,
                )
            self.assertIn("confirmation", str(cm.exception).lower())
            self.assertFalse((tmp / "quiescence" / "state.json").exists())
            self.assertFalse((tmp / "quiescence" / "owner.lock").exists())
            with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                manager.explicit_recovery(
                    acquisition_id="acq-" + "a" * 32,
                    confirmation=rollback.QUIESCENCE_RECOVERY_CONFIRMATION,
                    operator_identity="operator:test",
                    project=PROJECT,
                    allow_idempotent_idle=True,
                )
            self.assertFalse((tmp / "quiescence" / "state.json").exists())
            self.assertFalse((tmp / "quiescence" / "control.json").exists())

    def test_descriptor_less_lifecycle_acquisition_rejected_and_readonly_status_no_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store = rollback.QuiescenceStateStore(tmp / "quiescence")
            adapter = FakeQuiescenceControlAdapter()
            verifier = FakeQuiescenceVerifier()
            manager = rollback.QuiescenceManager(store, adapter, verifier)
            legacy = make_test_quiescence_context()
            legacy.pop("target_aware_contract_version", None)
            with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                manager.acquire(legacy)
            self.assertIn("descriptor-less lifecycle acquisition rejected", str(cm.exception).lower())
            self.assertEqual(adapter.calls, [])
            self.assertFalse((tmp / "quiescence").exists())

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            store = rollback.QuiescenceStateStore(tmp / "quiescence")
            adapter = FakeQuiescenceControlAdapter()
            adapter.preflight_target = lambda context, host_identity: None
            manager = rollback.QuiescenceManager(store, adapter, FakeQuiescenceVerifier())
            with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                manager.acquire(make_test_quiescence_context())
            self.assertIn("descriptor-less path rejected", str(cm.exception).lower())
            lifecycle_calls = {
                "prevent_new_cleanup_admission",
                "verify_control_plane_stopped",
                "verify_host_cleanup_gates",
                "inspect_cleanup_processes",
                "drain_admitted_cleanup",
                "verify_docker_operations_complete",
                "verify_no_unaccounted_cleanup_actors",
                "compensate_partial_acquisition",
                "release_cleanup_gates",
            }
            self.assertFalse(
                lifecycle_calls
                & {name for name, _payload in adapter.calls}
            )
            self.assertFalse((tmp / "quiescence").exists())

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
            spec = importlib.util.spec_from_file_location(
                f"canonical_f02_adapter_{time.time_ns()}", adapter_path
            )
            adapter_mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(adapter_mod)
            legacy = make_test_quiescence_context()
            legacy.pop("target_aware_contract_version", None)
            legacy["quiescence"] = {
                "owner": copy.deepcopy(QUIESCENCE_OWNER),
                "host_identity": copy.deepcopy(QUIESCENCE_HOST_IDENTITY),
                "acquisition_id": "acq-" + "a" * 32,
                "action": "legacy",
            }
            with mock.patch.object(adapter_mod, "_require_root", return_value=None):
                with self.assertRaises(adapter_mod.AdapterError) as cm:
                    adapter_mod.ProductionHostControlAdapter().preflight_target(
                        legacy, copy.deepcopy(QUIESCENCE_HOST_IDENTITY)
                    )
            self.assertIn("descriptor-less legacy acquisition rejected", str(cm.exception).lower())
            with mock.patch.object(
                adapter_mod,
                "_load_manifest_current_target",
                return_value={"context": make_test_quiescence_context()},
            ), mock.patch.object(adapter_mod, "_rollback", return_value=rollback):
                cli_request = adapter_mod._build_expected_context()
            self.assertEqual(cli_request["target_aware_contract_version"], 2)
            self.assertNotIn("target_descriptor", cli_request)
            with self.assertRaises(rollback.QuiescenceConfigError) as cm:
                rollback._bind_target_aware_context(
                    legacy,
                    acquisition_id="acq-" + "a" * 32,
                    host_identity=copy.deepcopy(QUIESCENCE_HOST_IDENTITY),
                    label="descriptor-less recovery/lease boundary",
                )
            self.assertIn("descriptor-less legacy lifecycle context rejected", str(cm.exception).lower())
            adapter_mod.STATE_DIR = tmp / "quiescence"
            adapter_mod.CONTROL_PATH = adapter_mod.STATE_DIR / "control.json"
            adapter_mod.GATES_DIR = adapter_mod.STATE_DIR / "gates"
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(adapter_mod.cmd_status(rollback), 0)
            payload = json.loads(out.getvalue())
            self.assertEqual(payload["command"], "status")
            self.assertFalse(adapter_mod.STATE_DIR.exists())
            self.assertFalse(adapter_mod.CONTROL_PATH.exists())
            self.assertFalse(adapter_mod.GATES_DIR.exists())

    def test_helper_and_adapter_canonical_self_artifact_verification(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            with self._patched_package_paths(fx):
                pair = rollback._load_verified_production_quiescence_adapters()
                self.assertEqual(len(pair), 2)
                other = tmp / "other-canonical-helper.py"
                other.write_bytes(fx.helper.read_bytes())
                with mock.patch.object(rollback, "__file__", str(other)):
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._load_verified_production_quiescence_adapters()
                self.assertIn("noncanonical quiescence helper invocation path rejected", str(cm.exception).lower())
            with self._patched_package_paths(fx):
                base_lstat = rollback._safe_lstat
                def helper_symlink_lstat(path):
                    p = Path(path)
                    if p == fx.helper:
                        return SimpleNamespace(
                            st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1,
                            st_dev=1, st_ino=2, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                        )
                    return base_lstat(path)
                with mock.patch.object(rollback, "_safe_lstat", side_effect=helper_symlink_lstat):
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._load_verified_production_quiescence_adapters()
                self.assertIn("symlink quiescence helper invocation path rejected", str(cm.exception).lower())
            helper_bytes = fx.helper.read_bytes()
            changed = bytearray(helper_bytes)
            changed[0] = ord("#") if changed[0] != ord("#") else ord("\n")
            fx.helper.write_bytes(bytes(changed))
            self._assert_loader_rejects(fx, "hash mismatch", allow_artifact_mutation=True)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
            spec = importlib.util.spec_from_file_location(
                f"canonical_f03_adapter_{time.time_ns()}", adapter_path
            )
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            adapter_bytes = adapter_path.read_bytes()
            temp_adapter = tmp / "courtzon-quiescence"
            temp_adapter.write_bytes(adapter_bytes)
            source = synthetic_canonical_library_source()
            helper_file = tmp / "courtzon-rollback"
            library_file = tmp / "rollback-release.py"
            helper_file.write_bytes(source)
            library_file.write_bytes(source)
            manifest_path = tmp / "package-manifest.json"
            manifest_path.write_bytes(
                rollback.build_quiescence_package_manifest_bytes(
                    source,
                    adapter_bytes,
                    helper_path=helper_file,
                    library_path=library_file,
                    adapter_path=temp_adapter,
                )
            )
            mod.PACKAGE_MANIFEST_PATH = manifest_path
            mod.ROLLBACK_LIB_PATH = library_file
            mod.HELPER_PATH = helper_file
            mod.ADAPTER_PATH = temp_adapter
            mod.__file__ = str(temp_adapter)
            real_lstat = Path.lstat
            trusted_files = {temp_adapter, helper_file, library_file, manifest_path}
            def adapter_lstat(path):
                p = Path(path)
                try:
                    real = real_lstat(p)
                except OSError:
                    return SimpleNamespace(
                        st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                        st_dev=1, st_ino=1, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                if p in trusted_files:
                    return SimpleNamespace(
                        st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=real.st_dev, st_ino=real.st_ino,
                        st_size=real.st_size, st_mtime_ns=real.st_mtime_ns,
                        st_atime_ns=real.st_atime_ns,
                    )
                return SimpleNamespace(
                    st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                    st_dev=real.st_dev, st_ino=real.st_ino,
                    st_size=0, st_mtime_ns=0, st_atime_ns=0,
                )
            def adapter_fstat(fd):
                real = os.fstat(fd)
                return SimpleNamespace(
                    st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                    st_dev=real.st_dev, st_ino=real.st_ino,
                    st_size=real.st_size, st_mtime_ns=real.st_mtime_ns,
                    st_atime_ns=real.st_atime_ns,
                )
            mod._validate_fixed_path = lambda path, **kwargs: Path(path)
            mod._trusted_lstat = adapter_lstat
            mod._safe_fstat = adapter_fstat
            verified = mod._verify_canonical_package_artifacts()
            self.assertEqual(verified["manifest"]["package_version"], "3e-canonical-1")
            other_adapter = tmp / "other-courtzon-quiescence"
            other_adapter.write_bytes(adapter_bytes)
            mod.__file__ = str(other_adapter)
            with self.assertRaises(mod.AdapterError) as cm:
                mod._verify_canonical_package_artifacts()
            self.assertIn("noncanonical quiescence adapter invocation path rejected", str(cm.exception).lower())
            mod.__file__ = str(temp_adapter)
            def adapter_symlink_lstat(path):
                p = Path(path)
                if p == temp_adapter:
                    return SimpleNamespace(
                        st_mode=0o120777, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=1, st_ino=2, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                return adapter_lstat(path)
            mod._trusted_lstat = adapter_symlink_lstat
            with self.assertRaises(mod.AdapterError) as cm:
                mod._verify_canonical_package_artifacts()
            self.assertIn("symlink quiescence adapter invocation path rejected", str(cm.exception).lower())
            mod._trusted_lstat = adapter_lstat
            temp_adapter.write_bytes(adapter_bytes + b"# replaced\n")
            with self.assertRaises(mod.AdapterError) as cm:
                mod._verify_canonical_package_artifacts()
            self.assertIn("identity mismatch", str(cm.exception).lower())

    def test_cross_loader_package_metadata_mismatches_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(
                tmp,
                adapter_source=self._adapter_source(
                    overrides={"QUIESCENCE_STATE_SCHEMA_VERSION": 2}
                ),
            )
            self._assert_loader_rejects(fx, "package contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(
                tmp,
                adapter_source=self._adapter_source(
                    overrides={"MANIFEST_SCHEMA_READ": (1, 3)}
                ),
            )
            self._assert_loader_rejects(fx, "package contract mismatch")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(
                tmp,
                adapter_source=self._adapter_source(
                    overrides={"COOLIFY_RUNTIME_PROFILES": {"4.7.12": {"version": "4.7.12", "cleanup_semantics_verified": False}}}
                ),
            )
            self._assert_loader_rejects(fx, "active runtime profile metadata")
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            changed_helper = fx.helper.read_bytes()
            manifest = rollback.build_quiescence_package_manifest(
                changed_helper, fx.adapter.read_bytes(),
                helper_path=fx.helper, library_path=fx.library, adapter_path=fx.adapter,
                package_version="mixed-package-version",
            )
            manifest_path = tmp / "mixed-manifest.json"
            manifest_path.write_bytes(
                (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")
            )
            with self._patched_package_paths(fx):
                old_manifest_path = rollback.PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH
                rollback.PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH = manifest_path
                try:
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._load_verified_production_quiescence_adapters()
                finally:
                    rollback.PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH = old_manifest_path
            self.assertIn("package_version", str(cm.exception).lower())

        def run_adapter_library_mismatch(library_source, label):
            with tempfile.TemporaryDirectory() as td:
                tmp = Path(td)
                adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
                spec = importlib.util.spec_from_file_location(
                    f"canonical_f04_adapter_{label}_{time.time_ns()}", adapter_path
                )
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                adapter_bytes = adapter_path.read_bytes()
                temp_adapter = tmp / "courtzon-quiescence"
                temp_adapter.write_bytes(adapter_bytes)
                helper_file = tmp / "courtzon-rollback"
                library_file = tmp / "rollback-release.py"
                helper_file.write_bytes(library_source)
                library_file.write_bytes(library_source)
                manifest_path = tmp / "package-manifest.json"
                manifest_path.write_bytes(
                    rollback.build_quiescence_package_manifest_bytes(
                        library_source,
                        adapter_bytes,
                        helper_path=helper_file,
                        library_path=library_file,
                        adapter_path=temp_adapter,
                    )
                )
                mod.PACKAGE_MANIFEST_PATH = manifest_path
                mod.ROLLBACK_LIB_PATH = library_file
                mod.HELPER_PATH = helper_file
                mod.ADAPTER_PATH = temp_adapter
                mod.__file__ = str(temp_adapter)
                real_lstat = Path.lstat
                trusted_files = {temp_adapter, helper_file, library_file, manifest_path}
                def adapter_lstat(path):
                    p = Path(path)
                    try:
                        real = real_lstat(p)
                    except OSError:
                        return SimpleNamespace(
                            st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                            st_dev=1, st_ino=1, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                        )
                    if p in trusted_files:
                        return SimpleNamespace(
                            st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                            st_dev=real.st_dev, st_ino=real.st_ino,
                            st_size=real.st_size, st_mtime_ns=real.st_mtime_ns,
                            st_atime_ns=real.st_atime_ns,
                        )
                    return SimpleNamespace(
                        st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                        st_dev=real.st_dev, st_ino=real.st_ino,
                        st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                def adapter_fstat(fd):
                    real = os.fstat(fd)
                    return SimpleNamespace(
                        st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=real.st_dev, st_ino=real.st_ino,
                        st_size=real.st_size, st_mtime_ns=real.st_mtime_ns,
                        st_atime_ns=real.st_atime_ns,
                    )
                mod._validate_fixed_path = lambda path, **kwargs: Path(path)
                mod._trusted_lstat = adapter_lstat
                mod._safe_fstat = adapter_fstat
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._load_verified_rollback_module(f"bad_meta_{label}")
                self.assertIn("canonical rollback library package metadata mismatch", str(cm.exception).lower())

        base_source = synthetic_canonical_library_source().decode("utf-8")
        self.assertIn("QUIESCENCE_STATE_SCHEMA_VERSION = 1\n", base_source)
        run_adapter_library_mismatch(
            base_source.replace(
                "QUIESCENCE_STATE_SCHEMA_VERSION = 1\n",
                "QUIESCENCE_STATE_SCHEMA_VERSION = 2\n",
            ).encode("utf-8"),
            "version",
        )
        self.assertIn("QUIESCENCE_ADAPTER_CONTRACT_VERSION = 2\n", base_source)
        run_adapter_library_mismatch(
            base_source.replace("QUIESCENCE_ADAPTER_CONTRACT_VERSION = 2\n", "").encode("utf-8"),
            "missing",
        )

    def test_bounded_artifact_reads_accept_exact_reject_oversized_and_truncated(self):
        with tempfile.TemporaryDirectory() as td:
            fx = self._fixture(Path(td))
            original_adapter = fx.adapter.read_bytes()
            with self._patched_package_paths(fx):
                raw, digest = rollback._read_package_artifact_file(
                    "adapter", fx.adapter, fx.manifest["artifacts"]["adapter"]
                )
                self.assertEqual(raw, original_adapter)
                self.assertEqual(digest, hashlib.sha256(original_adapter).hexdigest())
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                    rollback._read_verified_artifact_bytes(
                        fx.adapter,
                        hashlib.sha256(original_adapter).hexdigest(),
                        max_bytes=32,
                    )
                self.assertIn("maximum read limit", str(cm.exception).lower())
            with tempfile.TemporaryDirectory() as td2:
                fx2 = self._fixture(Path(td2))
                fx2.adapter.write_bytes(original_adapter + b"0123456789")
                with self._patched_package_paths(fx2):
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._read_package_artifact_file(
                            "adapter", fx2.adapter, fx2.manifest["artifacts"]["adapter"]
                        )
                self.assertIn("maximum read limit", str(cm.exception).lower())
            with tempfile.TemporaryDirectory() as td3:
                fx3 = self._fixture(Path(td3))
                truncated = original_adapter[:-1]
                fx3.adapter.write_bytes(truncated)
                entry = copy.deepcopy(fx3.manifest["artifacts"]["adapter"])
                entry["sha256"] = hashlib.sha256(truncated).hexdigest()
                with self._patched_package_paths(fx3):
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                        rollback._read_package_artifact_file("adapter", fx3.adapter, entry)
                self.assertIn("size mismatch", str(cm.exception).lower())
            with self._patched_package_paths(fx):
                entry = copy.deepcopy(fx.manifest["artifacts"]["adapter"])
                entry["size"] = rollback.QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES + 1
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError) as cm:
                    rollback._read_package_artifact_file("adapter", fx.adapter, entry)
                self.assertIn("exceeds maximum", str(cm.exception).lower())

    def test_strict_manifest_integer_validation_helper_and_adapter(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fx = self._fixture(tmp)
            base_manifest = fx.manifest
            adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
            spec = importlib.util.spec_from_file_location(
                f"canonical_f06_adapter_{time.time_ns()}", adapter_path
            )
            adapter = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(adapter)
            adapter.HELPER_PATH = fx.helper
            adapter.ROLLBACK_LIB_PATH = fx.library
            adapter.ADAPTER_PATH = fx.adapter
            self.assertEqual(
                rollback.validate_quiescence_package_manifest(
                    copy.deepcopy(base_manifest),
                    expected_helper_path=fx.helper,
                    expected_library_path=fx.library,
                    expected_adapter_path=fx.adapter,
                    helper_bytes=fx.helper.read_bytes(),
                    adapter_bytes=fx.adapter.read_bytes(),
                ),
                base_manifest,
            )
            cases = [
                ("schema_bool", lambda m: m.__setitem__("schema_version", True)),
                ("schema_float", lambda m: m.__setitem__("schema_version", 1.0)),
                ("schema_float_nonintegral", lambda m: m.__setitem__("schema_version", 1.5)),
                ("schema_string", lambda m: m.__setitem__("schema_version", "1")),
                ("adapter_contract_bool", lambda m: m["contracts"].__setitem__("adapter_contract_version", True)),
                ("adapter_contract_float", lambda m: m["contracts"].__setitem__("adapter_contract_version", 2.0)),
                ("adapter_contract_string", lambda m: m["contracts"].__setitem__("adapter_contract_version", "2")),
                ("read_member_float", lambda m: m["contracts"].__setitem__("manifest_schema_read", [1.0, 2])),
                ("read_member_bool", lambda m: m["contracts"].__setitem__("manifest_schema_read", [True, 2])),
                ("read_member_string", lambda m: m["contracts"].__setitem__("manifest_schema_read", ["1", 2])),
                ("read_member_nonintegral", lambda m: m["contracts"].__setitem__("manifest_schema_read", [1.5, 2])),
                ("size_bool", lambda m: m["artifacts"]["adapter"].__setitem__("size", True)),
                ("size_float", lambda m: m["artifacts"]["adapter"].__setitem__("size", float(m["artifacts"]["adapter"]["size"]))),
                ("size_string", lambda m: m["artifacts"]["adapter"].__setitem__("size", str(m["artifacts"]["adapter"]["size"]))),
            ]
            for label, mutate in cases:
                with self.subTest(case=label):
                    bad = copy.deepcopy(base_manifest)
                    mutate(bad)
                    with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                        rollback.validate_quiescence_package_manifest(
                            bad,
                            expected_helper_path=fx.helper,
                            expected_library_path=fx.library,
                            expected_adapter_path=fx.adapter,
                        )
                    with self.assertRaises(adapter.AdapterError) as adapter_cm:
                        adapter._validate_adapter_package_manifest(bad)
                    self.assertNotIn("artifact adapter path mismatch", str(adapter_cm.exception).lower())

    def test_low_level_manifest_writer_enforces_schema_policy(self):
        entries = manifest_entries()
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            original = b'{"prior":"must-survive"}\n'
            manifest_path.write_bytes(original)
            schema1 = manifest_v1(entries)
            with self.assertRaises(rollback.ManifestInvalidError) as cm:
                rollback.write_json_atomic(manifest_path, schema1)
            self.assertEqual(getattr(cm.exception, "code", None), "manifest_schema_read_only")
            self.assertEqual(manifest_path.read_bytes(), original)
            schema2 = manifest_v2(entries)
            rollback.write_json_atomic(manifest_path, schema2)
            self.assertEqual(
                json.loads(manifest_path.read_text(encoding="utf-8"))["schema_version"], 2
            )
            generic_path = tmp / "generic.json"
            generic = {"schema_version": 1, "unrelated": True}
            rollback.write_json_atomic(generic_path, generic)
            self.assertEqual(
                json.loads(generic_path.read_text(encoding="utf-8")), generic
            )

    def test_f05_expected_size_plus_one_and_bounded_reads_both_directions(self):
        import importlib.util
        adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
        spec = importlib.util.spec_from_file_location(
            f"f05_adapter_{time.time_ns()}", adapter_path
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            artifact = tmp / "artifact.bin"
            exact = b"abcdefghij"  # 10 bytes
            expected = len(exact)
            artifact.write_bytes(exact)
            real_lstat = Path.lstat
            real_os_read = os.read
            def fixed_lstat(path):
                p = Path(path)
                try:
                    real = real_lstat(p)
                except OSError:
                    return SimpleNamespace(
                        st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                        st_dev=1, st_ino=1, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                if p == artifact:
                    return SimpleNamespace(
                        st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=real.st_dev, st_ino=real.st_ino,
                        st_size=real.st_size, st_mtime_ns=0, st_atime_ns=0,
                    )
                return SimpleNamespace(
                    st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                    st_dev=real.st_dev, st_ino=real.st_ino,
                    st_size=0, st_mtime_ns=0, st_atime_ns=0,
                )
            def fixed_fstat(fd):
                real = os.fstat(fd)
                # Deliberately omit st_size to force the bounded read loop to
                # prove it never reads beyond expected-size-plus-one.
                return SimpleNamespace(
                    st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                    st_dev=real.st_dev, st_ino=real.st_ino,
                    st_size=0,
                )
            mod._validate_fixed_path = lambda path, **kwargs: Path(path)
            mod._trusted_lstat = fixed_lstat
            mod._safe_fstat = fixed_fstat
            read_counts = []
            def counting_read(fd, n):
                chunk = real_os_read(fd, n)
                read_counts.append(len(chunk))
                return chunk
            mod.PACKAGE_ARTIFACT_MAX_BYTES = 16 * 1024 * 1024
            with mock.patch.object(mod.os, "read", side_effect=counting_read):
                raw, digest, _st = mod._read_verified_fixed_file_bytes(
                    artifact, label="f05-exact", max_bytes=expected + 1,
                    expected_size=expected,
                )
                self.assertEqual(raw, exact)
                self.assertEqual(digest, hashlib.sha256(exact).hexdigest())
                self.assertLessEqual(sum(read_counts), expected + 1)
            artifact.write_bytes(exact + b"X")
            read_counts.clear()
            with mock.patch.object(mod.os, "read", side_effect=counting_read):
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._read_verified_fixed_file_bytes(
                        artifact, label="f05-plus-one", max_bytes=expected + 1,
                        expected_size=expected,
                    )
            self.assertIn("size", str(cm.exception).lower())
            self.assertLessEqual(sum(read_counts), expected + 1)
            self.assertEqual(sum(read_counts), expected + 1)
            artifact.write_bytes(exact + b"X" * 10000)
            read_counts.clear()
            with mock.patch.object(mod.os, "read", side_effect=counting_read):
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._read_verified_fixed_file_bytes(
                        artifact, label="f05-oversized", max_bytes=expected + 1,
                        expected_size=expected,
                    )
            self.assertIn("maximum read limit", str(cm.exception).lower())
            self.assertLessEqual(sum(read_counts), expected + 1)
            self.assertEqual(sum(read_counts), expected + 1)
            artifact.write_bytes(exact[:-1])
            read_counts.clear()
            with mock.patch.object(mod.os, "read", side_effect=counting_read):
                with self.assertRaises(mod.AdapterError) as cm:
                    mod._read_verified_fixed_file_bytes(
                        artifact, label="f05-truncated", max_bytes=expected + 1,
                        expected_size=expected,
                    )
            self.assertIn("size", str(cm.exception).lower())
            self.assertLessEqual(sum(read_counts), expected + 1)
            with self.assertRaises(mod.AdapterError) as cm:
                mod._bounded_package_artifact_read_limit(
                    "adapter", {"size": mod.PACKAGE_ARTIFACT_MAX_BYTES + 1}
                )
            self.assertIn("exceeds maximum", str(cm.exception).lower())
            for invalid in (None, -1, 1.0, True, "10", 3.5):
                with self.subTest(adapter_invalid_expected_size=invalid):
                    with self.assertRaises(mod.AdapterError):
                        mod._bounded_package_artifact_read_limit(
                            "adapter", {"size": invalid}
                        )

        with tempfile.TemporaryDirectory() as td:
            fx = self._fixture(Path(td))
            with self._patched_package_paths(fx):
                for role in ("helper", "library", "adapter"):
                    entry = fx.manifest["artifacts"][role]
                    path = getattr(fx, "manifest_path" if role == "manifest" else role)
                    raw, digest = rollback._read_package_artifact_file(role, path, entry)
                    self.assertEqual(len(raw), entry["size"])
                    self.assertEqual(digest, entry["sha256"])
                    self.assertLessEqual(entry["size"], rollback.QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES)
                for invalid in (None, -1, 1.0, True, "10", 3.5):
                    with self.subTest(helper_invalid_expected_size=invalid):
                        with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                            rollback._bounded_package_artifact_read_limit(
                                "helper", {"size": invalid}
                            )
                with self.assertRaises(rollback.QuiescenceAdapterUnavailableError):
                    rollback._bounded_package_artifact_read_limit(
                        "helper",
                        {"size": rollback.QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES + 1},
                    )

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            adapter_path = SCRIPT_PATH.parent / "quiescence-host-adapter.py"
            spec = importlib.util.spec_from_file_location(
                f"f05_adapter_capture_{time.time_ns()}", adapter_path
            )
            ad = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(ad)
            adapter_bytes = adapter_path.read_bytes()
            temp_adapter = tmp / "courtzon-quiescence"
            temp_adapter.write_bytes(adapter_bytes)
            source = synthetic_canonical_library_source()
            helper_file = tmp / "courtzon-rollback"
            library_file = tmp / "rollback-release.py"
            helper_file.write_bytes(source)
            library_file.write_bytes(source)
            manifest_path = tmp / "package-manifest.json"
            manifest_path.write_bytes(
                rollback.build_quiescence_package_manifest_bytes(
                    source, adapter_bytes, helper_path=helper_file,
                    library_path=library_file, adapter_path=temp_adapter,
                )
            )
            ad.PACKAGE_MANIFEST_PATH = manifest_path
            ad.ROLLBACK_LIB_PATH = library_file
            ad.HELPER_PATH = helper_file
            ad.ADAPTER_PATH = temp_adapter
            ad.__file__ = str(temp_adapter)
            real_lstat = Path.lstat
            trusted_files = {temp_adapter, helper_file, library_file, manifest_path}
            def fixed_lstat(path):
                p = Path(path)
                try:
                    real = real_lstat(p)
                except OSError:
                    return SimpleNamespace(
                        st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                        st_dev=1, st_ino=1, st_size=0, st_mtime_ns=0, st_atime_ns=0,
                    )
                if p in trusted_files:
                    return SimpleNamespace(
                        st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                        st_dev=real.st_dev, st_ino=real.st_ino, st_size=real.st_size,
                        st_mtime_ns=0, st_atime_ns=0,
                    )
                return SimpleNamespace(
                    st_mode=0o040755, st_uid=0, st_gid=0, st_nlink=2,
                    st_dev=real.st_dev, st_ino=real.st_ino, st_size=0,
                    st_mtime_ns=0, st_atime_ns=0,
                )
            def fixed_fstat(fd):
                real = os.fstat(fd)
                return SimpleNamespace(
                    st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1,
                    st_dev=real.st_dev, st_ino=real.st_ino, st_size=real.st_size,
                )
            ad._validate_fixed_path = lambda path, **kwargs: Path(path)
            ad._trusted_lstat = fixed_lstat
            ad._safe_fstat = fixed_fstat
            calls = []
            real_reader = ad._read_verified_fixed_file_bytes
            def capture_reader(path, **kwargs):
                calls.append((str(path), kwargs.get("max_bytes"), kwargs.get("expected_size")))
                return real_reader(path, **kwargs)
            with mock.patch.object(ad, "_read_verified_fixed_file_bytes", side_effect=capture_reader):
                ad._verify_canonical_package_artifacts()
            by_path = {path: (max_b, exp) for path, max_b, exp in calls}
            self.assertEqual(
                by_path[str(temp_adapter)],
                (len(adapter_bytes) + 1, len(adapter_bytes)),
            )
            self.assertEqual(
                by_path[str(helper_file)],
                (len(source) + 1, len(source)),
            )
            self.assertEqual(
                by_path[str(library_file)],
                (len(source) + 1, len(source)),
            )

    def test_f06_rollback_manifest_strict_numeric_boolean_and_context_types(self):
        entries = manifest_entries()
        valid_v2 = manifest_v2(entries)
        valid_v1 = manifest_v1(entries)
        self.assertEqual(rollback.validate_manifest_data(valid_v2, PROJECT), [])
        self.assertEqual(rollback.validate_manifest_data(valid_v1, PROJECT), [])
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            v1_path = tmp / "manifest-v1.json"
            v1_path.write_text(json.dumps(valid_v1), encoding="utf-8")
            self.assertEqual(rollback.load_manifest(v1_path, PROJECT)["schema_version"], 1)
            with self.assertRaises(rollback.ManifestInvalidError):
                rollback.write_manifest_atomic(v1_path, valid_v1, expected_project=PROJECT)

        def expect_errors(mutate, code=None):
            bad = copy.deepcopy(valid_v2)
            mutate(bad)
            errors = rollback.validate_manifest_data(bad, PROJECT)
            self.assertTrue(errors, "mutation unexpectedly validated")
            if code is not None:
                self.assertIn(code, {e.get("code") for e in errors})
            return errors

        for invalid in (True, 3.0, 3.5, "3", None):
            with self.subTest(field="coolify_application_id", value=invalid):
                expect_errors(
                    lambda m, v=invalid: m.__setitem__("coolify_application_id", v),
                    "manifest_application_id_invalid",
                )
        policy_int_fields = (
            ("total_retained_deployments", rollback.ROLLBACK_TOTAL_DEPLOYMENTS),
            ("previous_deployments_retained", rollback.ROLLBACK_PREVIOUS_DEPLOYMENTS),
            ("tags_per_deployment_per_service", rollback.ROLLBACK_TAGS_PER_DEPLOYMENT_PER_SERVICE),
            ("required_coolify_non_current_tags", rollback.REQUIRED_COOLIFY_NON_CURRENT_TAGS),
            ("history_query_limit", rollback.ROLLBACK_HISTORY_LIMIT),
        )
        for field_name, valid in policy_int_fields:
            for invalid in (True, float(valid), float(valid) + 0.5, str(valid), None):
                with self.subTest(policy_int=field_name, value=invalid):
                    expect_errors(
                        lambda m, f=field_name, v=invalid: m["policy"].__setitem__(f, v),
                        "manifest_policy_mismatch",
                    )
        for invalid in (1, 0, 1.0, 0.0, "true", "false", None):
            with self.subTest(policy_bool=invalid):
                expect_errors(
                    lambda m, v=invalid: m["policy"].__setitem__(
                        "rollback_policy_independent_of_coolify_retention", v
                    ),
                    "manifest_policy_mismatch",
                )
        retention_int_fields = (
            ("previous_deployments_retained", rollback.ROLLBACK_PREVIOUS_DEPLOYMENTS),
            ("total_retained_deployments", rollback.ROLLBACK_TOTAL_DEPLOYMENTS),
            ("required_coolify_non_current_tags", rollback.REQUIRED_COOLIFY_NON_CURRENT_TAGS),
            ("configured_docker_images_to_keep", rollback.REQUIRED_COOLIFY_NON_CURRENT_TAGS),
        )
        for field_name, valid in retention_int_fields:
            for invalid in (True, float(valid), float(valid) + 0.5, str(valid), None):
                with self.subTest(retention_int=field_name, value=invalid):
                    expect_errors(
                        lambda m, f=field_name, v=invalid: m["retention"].__setitem__(f, v),
                        "manifest_retention_invalid",
                    )
        for invalid in (1, 0, 1.0, 0.0, "true", "false", None):
            with self.subTest(retention_bool=invalid):
                expect_errors(
                    lambda m, v=invalid: m["retention"]["host_prune_guard"].__setitem__(
                        "safe", v
                    ),
                    "manifest_retention_invalid",
                )
        for invalid in (True, 3.0, 3.5, "3", None):
            with self.subTest(entry_deployment_id=invalid):
                errors = expect_errors(
                    lambda m, v=invalid: m["deployments"][0].__setitem__("deployment_id", v)
                )
                self.assertIn("invalid_deployment_id", {e.get("code") for e in errors})

        # Exact previously accepted examples now rejected.
        examples = (
            lambda m: m.__setitem__("coolify_application_id", "3"),
            lambda m: m["policy"].__setitem__("total_retained_deployments", 3.0),
            lambda m: m["policy"].__setitem__("previous_deployments_retained", 2.0),
            lambda m: m["policy"].__setitem__("tags_per_deployment_per_service", 2.0),
            lambda m: m["policy"].__setitem__("required_coolify_non_current_tags", 5.0),
            lambda m: m["policy"].__setitem__("rollback_policy_independent_of_coolify_retention", 1),
            lambda m: m["policy"].__setitem__("history_query_limit", 200.0),
        )
        for index, mutate in enumerate(examples):
            with self.subTest(previously_accepted_example=index):
                expect_errors(mutate)
        # Context deployment_id no longer coerces strings/floats/bools.
        entry = entries[1]
        protected = {
            svc: {
                "ref": entry["services"][svc]["retained_ref"],
                "image_id": entry["services"][svc]["image_id"],
            }
            for svc in rollback.ROLLBACK_SERVICES
        }
        for invalid in (True, 3.0, 3.5, "3", None):
            with self.subTest(context_deployment_id=invalid):
                with self.assertRaises(rollback.QuiescenceConfigError):
                    rollback.make_quiescence_context(
                        project=PROJECT,
                        role=entry["role"],
                        deployment_id=invalid,
                        commit=entry["commit"],
                        manifest_sha256="a" * 64,
                        protected_images=protected,
                    )
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            manifest_path = tmp / "manifest.json"
            manifest_path.write_bytes(
                (json.dumps(manifest_v2(entries), indent=2, sort_keys=True) + "\n").encode("utf-8")
            )
            base = rollback.build_restore_quiescence_context(
                PROJECT, manifest_path, entry
            )
            descriptor = synthetic_target_descriptor(
                base, QUIESCENCE_HOST_IDENTITY, "acq-" + "a" * 32
            )
            bad = copy.deepcopy(descriptor)
            bad["contract_version"] = 2.0
            bad.pop("evidence_hash", None)
            bad = rollback.seal_quiescence_evidence(bad)
            with self.assertRaises(rollback.QuiescenceConfigError):
                rollback.validate_sealed_target_descriptor(bad)

    def test_f08_all_public_manifest_writers_enforce_schema_and_full_structure(self):
        entries = manifest_entries()
        schema1 = manifest_v1(entries)
        schema2 = manifest_v2(entries)
        malformed_schema2 = copy.deepcopy(schema2)
        malformed_schema2.pop("deployments", None)

        def assert_untouched(path, original):
            if original is None:
                self.assertFalse(path.exists())
            else:
                self.assertEqual(path.read_bytes(), original)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            live = tmp / "manifest.json"
            original = b'{"prior":"must-survive"}\n'
            live.write_bytes(original)
            schema1_bytes = json.dumps(schema1).encode("utf-8")
            schema1_text = json.dumps(schema1)
            schema2_bytes = json.dumps(schema2).encode("utf-8")
            schema2_text = json.dumps(schema2)
            malformed_bytes = json.dumps(malformed_schema2).encode("utf-8")
            malformed_text = json.dumps(malformed_schema2)

            for label, fn in (
                ("write_bytes_atomic", lambda: rollback.write_bytes_atomic(live, schema1_bytes)),
                ("write_text_atomic_safe", lambda: rollback.write_text_atomic_safe(live, schema1_text)),
                ("write_json_atomic", lambda: rollback.write_json_atomic(live, schema1)),
                ("write_manifest_atomic", lambda: rollback.write_manifest_atomic(live, schema1, expected_project=PROJECT)),
            ):
                with self.subTest(schema1_writer=label):
                    with self.assertRaises(rollback.ManifestInvalidError) as cm:
                        fn()
                    self.assertEqual(getattr(cm.exception, "code", None), "manifest_schema_read_only")
                    assert_untouched(live, original)

            for label, fn in (
                ("write_bytes_atomic", lambda: rollback.write_bytes_atomic(live, schema2_bytes)),
                ("write_text_atomic_safe", lambda: rollback.write_text_atomic_safe(live, schema2_text)),
                ("write_json_atomic", lambda: rollback.write_json_atomic(live, schema2)),
                ("write_manifest_atomic", lambda: rollback.write_manifest_atomic(live, schema2, expected_project=PROJECT)),
            ):
                with self.subTest(schema2_valid_writer=label):
                    live.write_bytes(original)
                    fn()
                    self.assertEqual(json.loads(live.read_text(encoding="utf-8")), schema2)

            for label, fn in (
                ("write_bytes_atomic", lambda: rollback.write_bytes_atomic(live, malformed_bytes)),
                ("write_text_atomic_safe", lambda: rollback.write_text_atomic_safe(live, malformed_text)),
                ("write_json_atomic", lambda: rollback.write_json_atomic(live, malformed_schema2)),
                ("write_manifest_atomic", lambda: rollback.write_manifest_atomic(live, malformed_schema2, expected_project=PROJECT)),
            ):
                with self.subTest(schema2_malformed_writer=label):
                    live.write_bytes(original)
                    with self.assertRaises(rollback.ManifestInvalidError):
                        fn()
                    assert_untouched(live, original)

            # Partial/ambiguous manifest-shaped payloads do not evade policy.
            partial_cases = (
                (live, {"schema_version": 1}),
                (live, {"schema_version": 1, "project": PROJECT}),
                (tmp / "generic-name-with-deployments.json", {"schema_version": 1, "deployments": []}),
                (tmp / "generic-name-partial.json", {"schema_version": 2, "deployments": []}),
            )
            for index, (path, payload) in enumerate(partial_cases):
                with self.subTest(partial_payload=index):
                    existed = path.exists()
                    before = path.read_bytes() if existed else None
                    with self.assertRaises(rollback.ManifestInvalidError):
                        rollback.write_bytes_atomic(path, json.dumps(payload).encode("utf-8"))
                    assert_untouched(path, before)
            with self.subTest(partial_invalid_json_live_manifest=True):
                with self.assertRaises(rollback.ManifestInvalidError):
                    rollback.write_bytes_atomic(live, b"{not-json")
                assert_untouched(live, original)
            full_schema1_generic_path = tmp / "arbitrary-json-name.json"
            with self.subTest(full_schema1_evasive_name=True):
                with self.assertRaises(rollback.ManifestInvalidError):
                    rollback.write_bytes_atomic(
                        full_schema1_generic_path,
                        json.dumps(schema1).encode("utf-8"),
                    )
                assert_untouched(full_schema1_generic_path, None)

            # Generic JSON/text/byte behavior preserved.
            generic_json = tmp / "generic.json"
            generic_payload = {"schema_version": 1, "unrelated": True}
            rollback.write_json_atomic(generic_json, generic_payload)
            self.assertEqual(json.loads(generic_json.read_text(encoding="utf-8")), generic_payload)
            status_like = tmp / "status-like.json"
            status_payload = {
                "schema_version": 2, "project": PROJECT,
                "evaluated_at": "2026-12-20T00:00:00Z", "status": "HEALTHY",
                "verdict": "PASS", "policy": {"total_retained_deployments": 3},
            }
            rollback.write_json_atomic(status_like, status_payload)
            self.assertEqual(json.loads(status_like.read_text(encoding="utf-8")), status_payload)
            generic_text = tmp / "generic.txt"
            rollback.write_text_atomic_safe(generic_text, "plain text\n")
            self.assertEqual(generic_text.read_text(encoding="utf-8"), "plain text\n")
            generic_bin = tmp / "generic.bin"
            bin_payload = b"\x00\xffbinary-data"
            rollback.write_bytes_atomic(generic_bin, bin_payload)
            self.assertEqual(generic_bin.read_bytes(), bin_payload)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            live = tmp / "live" / "manifest.json"
            live.parent.mkdir(parents=True)
            schema1_bytes = (json.dumps(schema1, indent=2, sort_keys=True) + "\n").encode("utf-8")
            live.write_bytes(schema1_bytes)
            self.assertEqual(rollback.load_manifest(live, PROJECT)["schema_version"], 1)
            archived = rollback.preserve_manifest_snapshot(live)
            self.assertIsNotNone(archived)
            archive_path = Path(archived["path"])
            self.assertTrue(archive_path.is_file())
            self.assertEqual(archive_path.read_bytes(), schema1_bytes)
            self.assertEqual(live.read_bytes(), schema1_bytes)
            with self.assertRaises(rollback.ManifestInvalidError):
                rollback.write_bytes_atomic(live, schema1_bytes)
            self.assertEqual(live.read_bytes(), schema1_bytes)

    def test_legacy_helper_governance_and_canonical_docs_assertions(self):
        runbook = (SCRIPT_PATH.parent.parent / "docs" / "operations" / "ROLLBACK_RUNBOOK.md").read_text(encoding="utf-8")
        governance = (SCRIPT_PATH.parent.parent / "docs" / "release" / "DEPLOYMENT_GOVERNANCE.md").read_text(encoding="utf-8")
        for label, doc in (("runbook", runbook), ("governance", governance)):
            self.assertIn("canonical package", doc.lower(), label)
            self.assertIn("quiescence-package-manifest.json", doc, label)
            self.assertIn("legacy", doc.lower(), label)
            self.assertIn("e111599166d474dbd18bed171f163429b9aada6a4c6c57a10179f3db2f3b7bcc", doc, label)
            self.assertIn("4.7.13", doc, label)
            self.assertIn("not verified", doc.lower(), label)
            self.assertIn("F-05", doc, label)
            self.assertIn("OPEN", doc, label)
        helper_source = SCRIPT_PATH.read_text(encoding="utf-8")
        adapter_source = Path(adapter_path).read_text(encoding="utf-8") if False else (SCRIPT_PATH.parent / "quiescence-host-adapter.py").read_text(encoding="utf-8")
        for forbidden in ("COURTZON_BYPASS", "SKIP_TARGET_DESCRIPTOR", "COURTZON_SKIP_QUIESCENCE", "COURTZON_EMERGENCY_RECOVERY", "COURTZON_ROLLBACK_FORCE"):
            self.assertNotIn(forbidden, helper_source)
            self.assertNotIn(forbidden, adapter_source)

    def test_repository_manifest_matches_exact_artifact_bytes_and_contract_metadata(self):
        manifest_path = SCRIPT_PATH.parent / "quiescence-package-manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        helper = SCRIPT_PATH.read_bytes()
        adapter = (SCRIPT_PATH.parent / "quiescence-host-adapter.py").read_bytes()
        validated = rollback.validate_quiescence_package_manifest(
            manifest, helper_bytes=helper, adapter_bytes=adapter
        )
        self.assertEqual(
            validated["artifacts"]["helper"],
            {
                "path": "/usr/local/sbin/courtzon-rollback",
                "size": len(helper),
                "sha256": hashlib.sha256(helper).hexdigest(),
            },
        )
        self.assertEqual(
            validated["artifacts"]["library"],
            {
                "path": "/usr/local/lib/courtzon-quiescence/rollback-release.py",
                "size": len(helper),
                "sha256": hashlib.sha256(helper).hexdigest(),
            },
        )
        self.assertEqual(
            validated["artifacts"]["adapter"],
            {
                "path": "/usr/local/sbin/courtzon-quiescence",
                "size": len(adapter),
                "sha256": hashlib.sha256(adapter).hexdigest(),
            },
        )


def stat_mode_dir(bits):
    return 0o040000 | (bits & 0o777)


if __name__ == "__main__":
    unittest.main()
