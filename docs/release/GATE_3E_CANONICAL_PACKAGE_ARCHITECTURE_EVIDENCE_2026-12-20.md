# CourtZon Live — Gate 3E Canonical Package Architecture Evidence — 2026-12-20

| Field | Value |
|---|---|
| Scope | Repository-only canonical package architecture implementation, documentation, and isolated synthetic validation |
| Repository root | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch / HEAD | `fix/courtzon-live-phase1` / `6d7f8404f1faaaa20b43ca62ae3029f1eaafed08` (unchanged before/after) |
| Verdict | **PASS — repository implementation complete and isolated synthetic validation complete.** Native POSIX validation **not performed**; Production compatibility **not established**; Production migration **not authorized**. |
| Baseline status | 16 modified tracked, 34 untracked, 0 staged, 64 relevant ignored entries |
| Test result | **223 total test methods; 220 passed/executed; 3 historical platform skips; 0 failures/errors** (`Ran 223 tests ... OK (skipped=3)`, plain and isolated audit-hook rerun exit 0) |

This task did not modify Production, Git history, or historical audit reports. No secrets or credentials were added.

> **Post-remediation update (repository-only, 2026-12-20):** independent review remediation findings F-02, F-03, F-04, F-05 (bounded artifact reads), F-06, and F-08 are CLOSED with executed isolated regression evidence; **F-01 is `RISK_ACCEPTED_TEMPORARILY`** (explicit temporary risk acceptance of the unkeyed SHA-256 residual risk, NOT technical closure; no digital signatures, HMAC, signing keys, or external trust anchor implemented) and **F-07 remains OPEN / DEFERRED / NOT VERIFIED** (`NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`). Overall remediation verdict is **PARTIAL**. Current post-remediation hashes, test evidence, and changed-path status are recorded in §16; prior sections preserve the original evidence snapshot.
>
> **Residual remediation update (repository-only, 2026-12-20):** independent residual findings for F-05 (adapter expected-size-plus-one reads), F-06 (rollback-manifest strict numeric/Boolean types), and F-08 (all public manifest-writing APIs) were further remediated and verified in isolated tests; current evidence, hashes, and status are recorded in §17, which supersedes the corresponding partial closure details in §16 for those three findings. **F-01 remains `RISK_ACCEPTED_TEMPORARILY` (not technical closure; no signatures/HMAC/keys/external trust anchor implemented); F-07 remains OPEN / DEFERRED / NOT VERIFIED; historical Production F-05 remains OPEN; overall remediation verdict remains PARTIAL.** No Production compatibility, installation, or migration is claimed or authorized.

---

## 1. Executive verdict

**Repository implementation: COMPLETE. Isolated synthetic validation: PASS. Native POSIX validation: NOT PERFORMED. Production compatibility: NOT ESTABLISHED. Production migration: NOT AUTHORIZED.**

The canonical architecture is now:

- **Option A — single-file helper/library architecture plus explicit package manifest.**
- `scripts/rollback-release.py` is the single Python source for both the CLI helper and imported rollback library. Installed helper and library copies must be byte-identical.
- `scripts/quiescence-host-adapter.py` is the separate host adapter.
- `scripts/quiescence-package-manifest.json` (installed path `/usr/local/lib/courtzon-quiescence/package-manifest.json`) is the single authoritative expected-hash/contract metadata file.
- Every loader verifies exact artifact bytes/sizes/hashes and package contracts, rejects partial/mixed/stale packages before any mutation, and has no fallback or environment/CLI/caller-path selector.
- Target descriptor contract v2 protections are preserved; public factory still rejects caller descriptors; manager acquisition/active-lease binding remains mandatory.
- Manifest schema 1 is read-only compatible; schema 2 is the only writable schema; write-time guard rejects schema 1; legacy schema-1-only helpers reject schema 2.
- Coolify runtime compatibility is separated from generic package compatibility: only the historically evidenced `4.7.12` profile is defined; `4.7.13` is deliberately unsupported and fails closed without embedding unverified semantics.
- Legacy unguarded helper remains documented as incompatible; no emergency bypass was added; F-05/OI-05/Governance R-01/Gate 3D/Production migration statuses are preserved.

---

## 2. Baseline and preservation proof

### Initial baseline

| Item | Recorded value |
|---|---|
| Branch / HEAD | `fix/courtzon-live-phase1` / `6d7f8404f1faaaa20b43ca62ae3029f1eaafed08` |
| Modified tracked / untracked / staged / ignored | 16 / 34 / 0 / 64 |
| `scripts/rollback-release.py` | 398,125 bytes; SHA-256 `6c62659702efc6a89ec773a035c6ee1fe899624c248406d43c8575f7527417ad` |
| `scripts/quiescence-host-adapter.py` | 190,236 bytes; SHA-256 `9062c0456d69170e9296c0be8c756f62403a1d4cacd765724a21eb39d564e60b` |
| `scripts/tests/rollback-release.test.py` | 581,282 bytes; SHA-256 `d5b24377baf4a258c684d2b50e6faccb168374fb5c1459d1ee3c5a8a1e17a06f` |
| `docs/operations/ROLLBACK_RUNBOOK.md` | 77,652 bytes; SHA-256 `4edaf89c7c9ef2cc7033a3dae3c01b4ecf7263b924a1e04b1163bc73914cfd22` |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | 42,810 bytes; SHA-256 `73a35db26edcab22a7c81448809abfc9ef35d2ad77771f78e541ae1605138eb7` |

All pre-existing modified/untracked work was preserved. No unrelated file was overwritten. No Git staging, commit, push, pull, checkout, reset, stash, branch, tag, or clean was performed.

---

## 3. Architecture alternatives and decision

### A. Selected — single-file helper/library + explicit package manifest

- One Python source (`rollback-release.py`) is both CLI entry point and imported library.
- Two installed copies (helper executable and library import path) must be exact byte-identical copies of that source.
- Adapter is separate source; loads only the canonical manifest-verified library.
- Package manifest breaks the cyclic embedded-hash problem inherent in making helper embed adapter hash while adapter embeds helper hash.
- CLI behavior is confined to `if __name__ == "__main__"`; import has no CLI side effects.
- Safest/simplest: no duplicate state-machine/contract source to drift; one authoritative manifest; partial installation impossible without manifest/hash rejection.

### B. Rejected — separate CLI and library modules

- Would split the 418 KB helper/state-machine/descriptor implementation into additional source artifacts, creating duplicate contract logic/functions and another artifact to keep synchronized.
- Increases partial-install and mixed-version risk (four code artifacts plus metadata).
- Offers no security advantage because canonical library source still has to be verified against the same trust root.
- Retained single-file architecture and introduced explicit manifest metadata as the independent authority instead.

**Decision:** Option A selected and implemented.

---

## 4. Canonical package model

- **Package format:** `courtzon-quiescence-package`
- **Manifest schema:** `1`
- **Package version:** `3e-canonical-1`
- **Adapter contract:** `2`
- **Target descriptor contract:** `2`
- **Manifest schemas:** read `[1, 2]`; write `2` only
- **Quiescence state schema:** `1`
- **Quiescence evidence schema:** `1`
- **Supported Coolify runtime profiles:** `["4.7.12"]` only (historical Gate 3C Stage 3/4 evidence; `4.7.13` unsupported)
- **Authoritative package manifest path:** `/usr/local/lib/courtzon-quiescence/package-manifest.json` (repository: `scripts/quiescence-package-manifest.json`)
- **Artifact roles and paths:**
  - `helper`: `/usr/local/sbin/courtzon-rollback`
  - `library`: `/usr/local/lib/courtzon-quiescence/rollback-release.py` — must be byte-identical to helper
  - `adapter`: `/usr/local/sbin/courtzon-quiescence`

The manifest is the single authoritative expected-hash/contract metadata source. Helper/adapter source no longer contains competing per-artifact expected-hash constants (`PRODUCTION_QUIESCENCE_ADAPTER_SHA256`, `PRODUCTION_QUIESCENCE_LIBRARY_SHA256`, adapter `ROLLBACK_LIB_SHA256`/`EXPECTED_HELPER_SHA256` removed). The manifest is root-owned fixed-path metadata; unkeyed SHA-256 is deterministic integrity identity, not authenticity/signature/HMAC against root-level compromise.

---

## 5. Artifact dependency graph

```text
Package manifest (fixed root-owned path)
  ├─ artifact helper  (path, size, sha256 = H)
  ├─ artifact library (path, size, sha256 = H)   ← must be byte-identical to helper
  ├─ artifact adapter (path, size, sha256 = A)
  └─ contracts/versions/runtime-profile list

Helper CLI/library (bytes H)
  ├─ reads/validates manifest schema + contracts + fixed paths
  ├─ verifies own running bytes/size/hash == manifest helper H
  ├─ verifies fixed helper path bytes == H and fixed library path bytes == H
  ├─ verifies helper bytes == library bytes
  ├─ reads fixed adapter bytes == manifest adapter A (size/hash)
  ├─ compiles/executes exact verified adapter bytes
  ├─ verifies adapter package/version/contracts/runtime-profile attributes
  └─ instantiates/validates adapter + verifier pair

Adapter (bytes A)
  ├─ reads/validates manifest schema + contracts + fixed paths
  ├─ verifies own running bytes/size/hash == manifest adapter A
  ├─ verifies fixed helper path == helper H and library path == library H
  ├─ verifies helper bytes == library bytes
  └─ compiles exact verified library bytes into control/verifier module instances
```

No loader reads an arbitrary caller/environment-selected path or falls back to a legacy/older artifact. Every rejection happens before state/control/lock/Docker/Compose/manifest/override/evidence/gate mutation.

---

## 6. Exact hash constants and loader paths

### Package manifest (repository generated content)

```json
{
  "artifacts": {
    "adapter": {
      "path": "/usr/local/sbin/courtzon-quiescence",
      "sha256": "1fbf53c9cde518072f09f64f4ae4ccc01511fde0f13c7a2db327d1c4631059a4",
      "size": 200385
    },
    "helper": {
      "path": "/usr/local/sbin/courtzon-rollback",
      "sha256": "e7582eb90c096b9c0a6f79c6fdaa03597c648e143adf0339c3839d8a1cca4f48",
      "size": 418008
    },
    "library": {
      "path": "/usr/local/lib/courtzon-quiescence/rollback-release.py",
      "sha256": "e7582eb90c096b9c0a6f79c6fdaa03597c648e143adf0339c3839d8a1cca4f48",
      "size": 418008
    }
  },
  "contracts": {
    "adapter_contract_version": 2,
    "manifest_schema_read": [1, 2],
    "manifest_schema_write": 2,
    "quiescence_evidence_schema": 1,
    "quiescence_state_schema": 1,
    "supported_coolify_runtime_profiles": ["4.7.12"],
    "target_descriptor_contract_version": 2
  },
  "package_format": "courtzon-quiescence-package",
  "package_version": "3e-canonical-1",
  "schema_version": 1
}
```

Repository manifest: `scripts/quiescence-package-manifest.json`, 1,023 bytes, SHA-256 `9824537e7ea7b1ed0870c6789de2c1eba5fe9e983946df232cf0633fd0a89cfe`.

### Helper loader path symbols/functions

- Paths: `PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH`, `PRODUCTION_QUIESCENCE_HELPER_PATH`, `PRODUCTION_QUIESCENCE_LIBRARY_PATH`, `PRODUCTION_QUIESCENCE_ADAPTER_PATH`, `PRODUCTION_QUIESCENCE_STATE_DIR`, `PRODUCTION_ROLLBACK_MANIFEST_PATH`.
- Constants: `QUIESCENCE_PACKAGE_FORMAT`, `QUIESCENCE_PACKAGE_FORMAT_VERSION`, `QUIESCENCE_PACKAGE_VERSION`, `QUIESCENCE_ADAPTER_CONTRACT_VERSION`, `TARGET_DESCRIPTOR_CONTRACT_VERSION`, `QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES`.
- Manifest/verification: `build_quiescence_package_manifest`, `build_quiescence_package_manifest_bytes`, `validate_quiescence_package_manifest`, `_read_trusted_package_manifest_bytes`, `_load_quiescence_package_manifest`, `_current_helper_artifact_bytes`, `_read_package_artifact_file`, `_validate_adapter_module_package_contract`, `_load_verified_production_quiescence_adapters`.
- Adapter byte loading: `_import_verified_adapter_module_from_bytes` compiles exact verified bytes; no second path reopen.

### Adapter loader path symbols/functions

- Paths: `PACKAGE_MANIFEST_PATH`, `ROLLBACK_LIB_PATH`, `HELPER_PATH`, `ADAPTER_PATH`, `STATE_DIR`, `CONTROL_PATH`, `GATES_DIR`, `EVIDENCE_DIR`, `MANIFEST_PATH`.
- Constants: `PACKAGE_FORMAT`, `PACKAGE_FORMAT_VERSION`, `PACKAGE_VERSION`, `ADAPTER_CONTRACT_VERSION`, `TARGET_CONTRACT_VERSION`, `MANIFEST_SCHEMA_READ`, `MANIFEST_SCHEMA_WRITE`, `QUIESCENCE_STATE_SCHEMA_VERSION`, `QUIESCENCE_EVIDENCE_SCHEMA_VERSION`, `COOLIFY_RUNTIME_PROFILE_ID`, `SUPPORTED_COOLIFY_RUNTIME_PROFILES`, `COOLIFY_RUNTIME_PROFILES`, `DEPLOYMENT_PROFILE`.
- Manifest/verification: `_validate_adapter_package_manifest`, `_load_package_manifest`, `_verify_canonical_package_artifacts`, `_load_verified_rollback_module`.
- Runtime profile: `_configured_coolify_runtime_profile(...)`; only explicitly verified profiles are accepted; unsupported `4.7.13` raises `AdapterError`.

### Generation/verification process

`build_quiescence_package_manifest_bytes(helper_bytes, adapter_bytes)` deterministically emits sorted-key JSON + trailing newline from exact bytes. Repository command is recorded in `ROLLBACK_RUNBOOK.md` §0.3. Tests independently recompute SHA-256/size, verify exact manifest bytes, and reject stale/mixed metadata. Any helper/adapter edit requires manifest regeneration and revalidation.

---

## 7. Contract compatibility matrix

| Contract / boundary | Defined value | Repository implementation | Production status |
|---|---|---|---|
| Package format/schema/version | `courtzon-quiescence-package` / schema `1` / `3e-canonical-1` | Consistent helper/adapter/manifest; tests verify | Production installed artifacts are old incompatible package; no canonical manifest |
| Adapter contract | `2`; `preflight_target` mandatory; target descriptor v2; strict pair/separate objects | Preserved and required; synthetic and existing tests pass | Production adapter `4818191c...` lacks `preflight_target`/target-aware contract |
| Target descriptor contract | `2`; manager lifecycle only; public factory rejects caller descriptors; active lease binding | Preserved; new binding test + existing residual tests pass | Not Production-verified; Production Coolify 4.7.13/package mismatch blocks |
| Manifest schemas | Read `[1,2]`; write `2` only; schema1 read-only compatibility; old schema1 helper rejects schema2 | `assert_manifest_schema_writable`/`write_manifest_atomic`; tests verify | Production manifest schema1 readable in principle; current previous_2 images missing; no migration run |
| Quiescence state/evidence | Schema `1`; explicit recovery confirmation; fail-closed default adapters | Preserved; existing recovery/residual tests pass | Historical IDLE/released state observed; no Production mutation |
| Coolify runtime profile | `["4.7.12"]` historical evidence only; `4.7.13` unsupported/fail-closed | Explicit profile config and rejection tests | Production preflight observed `4.7.13`; **NOT VERIFIED**; compatibility not established |
| Loader trust | Root-owned fixed paths, exact manifest hashes, metadata/ancestor/symlink/hardlink/identity checks, no fallback | Implemented and tested; unkeyed integrity only | Production migration not authorized |

---

## 8. Manifest/state compatibility

- Schema 1 manifests remain readable for read-only inspection; `load_manifest`/`validate_manifest_data` accept `{1,2}`.
- `assert_manifest_schema_writable` rejects schema 1 with `ManifestInvalidError` (`manifest_schema_read_only`); `write_manifest_atomic` validates schema, structure, and project before atomic write; only schema 2 is writable.
- `_build_manifest_document`/sync emit schema 2; old schema-1-only legacy helpers reject schema 2, preventing silent downgrades. Mixed-version helpers cannot rewrite each other's manifests (write rejects schema1; legacy rejects schema2).
- `status-refresh` remains read-only relative to the primary manifest and persists only the status sidecar; fixed `current`/`previous`/`previous_2` roles are unchanged; missing historical images are never fabricated, retagged, or automatically recreated.
- Quiescence state/evidence schemas remain schema 1; explicit recovery requires confirmation token and compatible verified package/adapter; incompatible package recovery fails closed without state/control/override/evidence mutation. No automatic bypass was added.

---

## 9. Partial-install failure matrix

All loader rejection tests assert the exact failure classification, no state/control/owner-lock/override/evidence/gate writes, no Docker/Compose calls, no manifest/evidence writes, and package artifact bytes unchanged (except the intentional replacement simulation).

| Rejection case | Observed rejection reason class | Side-effect result |
|---|---|---|
| Missing helper, library, adapter, or package manifest | `incomplete canonical quiescence package artifact set: missing <roles>` | No side effects |
| Any missing pair of the four package files (all combinations) | same incomplete-package rejection | No side effects |
| Helper artifact hash/size mismatch | package hash mismatch / helper artifact identity mismatch | No side effects |
| Adapter artifact hash/size mismatch | adapter hash mismatch | No side effects |
| Library artifact hash/size mismatch | library SHA-256/hash mismatch | No side effects |
| Helper/library canonical identity differs | manifest validation `identity differs` | No side effects |
| Stale manifest vs modified helper/adapter bytes | artifact identity mismatch | No side effects |
| Wrong package format/version/schema | manifest validation package format/schema error | No side effects |
| Wrong adapter/target descriptor contract version | contract mismatch / package contract mismatch | No side effects |
| Symlink metadata substitution | `non-symlink` rejection | No side effects |
| Hard-link substitution | `hardlink` rejection | No side effects |
| Wrong owner / writable mode | root-owned / group-world writable rejection | No side effects |
| Parent/ancestor symlink substitution | ancestor rejection | No side effects |
| Artifact replaced after manifest verification before use | adapter/library hash mismatch | No side effects |
| Import syntax failure | adapter failed to load | No side effects |
| Missing mandatory adapter method (`preflight_target`) | missing method contract rejection | No side effects |
| Adapter package/contract attribute mismatch | package contract mismatch | No side effects |
| Schema 1 mutation/downgrade attempt | `manifest_schema_read_only`; bytes preserved | No side effects |
| Unsupported manifest schema 3 | `manifest_unsupported_schema` | No side effects |
| Old schema-1-only helper vs schema-2 manifest | schema-2 manifest not readable as schema 1 | No side effects |
| Unsupported Coolify runtime (`4.7.13`) / manifest profile `4.7.13` | unsupported runtime profile / manifest contract rejection | No side effects |
| Recovery with incompatible/unavailable package | fail-closed adapter unavailable, no state/control | No side effects |

Native POSIX-specific symlink/ownership/mode behavior remains unverified here; Windows metadata simulations exercise the rejection branches only, not kernel semantics.

---

## 10. Test inventory and exact results

### Inventory (AST-verified, final)

| Class | Test methods |
|---|---:|
| `RollbackReleaseUnitTests` | 102 |
| `Phase0LegacyRestrictionTests` | 16 |
| `Phase1QuiescenceAwareIntegrationTests` | 43 |
| `Phase2TargetAwareCompatibilityTests` | 34 |
| `Phase2RemediationTests` | 18 (17 prior + 1 canonical target-binding test) |
| `CanonicalPackageArchitectureTests` | 10 new targeted tests |
| **Total** | **223** |

No historical regression test was removed. Existing loader tests/fixtures were adapted in place to the canonical package manifest, including `test_phase1_loader_imports_verified_pair_with_contract_marker`, `test_phase1_loader_rejects_malformed_adapter_module_or_contract`, `test_phase1_repository_adapter_contract_and_three_gate_alignment`, `test_phase2_loader_constant_matches_repository_adapter_artifact`, `test_remediation_lazy_library_loading_hardened_path_identity_and_hash`, and shared fixture helpers `_patch_loader_constants`/`_valid_adapter_source`.

New tests cover:
- A/B/K: canonical manifest identity, hash consistency, independent recomputation, byte-change sensitivity, deterministic identity, stale metadata rejection, exact artifact loading.
- B/C/D/J: exact package loading, missing/partial artifacts, mixed-version/hash mismatches, wrong identity/contract/version, symlink/hardlink/owner/mode/ancestor rejections, replacement-after-manifest, import failure, missing method, zero-side-effect assertions.
- F: manifest schema1 read-only, schema2 write, schema3 rejection, downgrade prevention.
- E: target descriptor contract v2, public factory descriptor rejection, active manager acquisition/lease binding.
- G: explicit recovery confirmation and incompatible-package fail-closed behavior.
- H: Coolify runtime profile 4.7.13 unsupported/fail-closed and manifest profile mismatch.
- I: canonical package/legacy governance documentation assertions and forbidden-bypass source scan.
- K: repository manifest matches exact artifact bytes; manifest generation/reproducibility.

### Exact executed results

| Command | Result |
|---|---|
| `python -X utf8 -B scripts/tests/rollback-release.test.py` | **`Ran 223 tests in 43.360s — OK (skipped=3)`**, exit 0 |
| Isolated audit-hook rerun (`%TEMP%\opencode\cz_canonical_audit_runner.py`, blocking socket/subprocess/os exec/spawn/Docker-socket/UNC open events) | **`Ran 223 tests in 45.246s — OK (skipped=3)`**, exit 0; no blocked event |
| `python -X utf8 -B -` AST parse of helper/adapter/test source | `AST_OK` for all three |
| Independent helper function manifest verification against exact file bytes | `MANIFEST_VERIFIED_OK`; helper/library hashes equal |
| `git diff --check` | exit 0 (only pre-existing Git LF/CRLF warnings; no whitespace errors) |

Totals: **223 tests; 220 passed/executed; 3 skipped; 0 failures/errors.** New canonical tests all passed with 0 skips.

---

## 11. Isolated validation environment

- Windows host, Python `3.12.10`; no native Linux/POSIX runtime; tests ran only with `-B` in disposable temp directories.
- Synthetic fixtures: fake Docker command router, synthetic adapter/verifier classes, synthetic host/manifest/gate fixtures, metadata shims for symlink/owner/mode where Windows lacks POSIX behavior.
- All package loader tests mock/patch write functions (`write_json_atomic`, `write_text_atomic_safe`), Docker/Compose helpers, and metadata wrappers; no real Docker/Compose/helper execution.
- Audit hook blocked `socket.__new__`, `socket.connect`, `socket.bind`, `socket.listen`, `subprocess.Popen`, `os.system`, `os.exec`, `os.spawn`, `docker.sock` opens, and UNC paths; audit hook is a test isolation aid, not a complete security boundary.
- No Docker/Podman, WSL, SSH, Production, Coolify, MySQL/MariaDB, Redis/BullMQ, Paymob, external network, GitHub API/workflow, or service/deployment operation occurred.

---

## 12. Skipped/not-verified platform tests

The same **3 historical Windows platform-conditional skips** remain; all new tests ran with 0 skips:

1. `RollbackReleaseUnitTests.test_helper_lock_serializes_and_times_out` — POSIX `fcntl`/flock required.
2. `RollbackReleaseUnitTests.test_quiescence_symlink_and_path_traversal_rejected` — OS symlink creation unavailable.
3. `RollbackReleaseUnitTests.test_status_refresh_path_traversal_and_symlink_attempts_fail_closed` — symlink-creation unavailable paths.

**Native POSIX validation: NOT PERFORMED / NOT VERIFIED.** Windows metadata simulations do not prove native POSIX `flock`, `O_NOFOLLOW`, symlink, ownership/permission, hardlink, or replacement behavior. No native Linux environment was available; WSL/Docker/containers/remote hosts remain prohibited.

---

## 13. Documentation changes

- `docs/operations/ROLLBACK_RUNBOOK.md`: added §0 "Canonical package architecture, generation and verification" documenting selected Option A/rejected B, exact artifact roles/paths/hashes, loader dependency graph, generation command, independent verification, manifest schema1 read-only/schema2 write/downgrade prevention, Coolify 4.7.12/4.7.13 boundary, legacy helper risk, preserved governance statuses, and Production migration blockers.
- `docs/release/DEPLOYMENT_GOVERNANCE.md`: added dated Gate 3E canonical package architecture governance block with same decisions, hashes/contracts, package authenticity/integrity limitation, runtime boundary, legacy governance, and preserved statuses;
- Historical audit/evidence reports were not rewritten; no overall project completion/phase count changed.

---

## 14. Final file sizes and SHA-256 hashes

| File | Final bytes | Final SHA-256 |
|---|---:|---|
| `scripts/rollback-release.py` | 418,008 | `e7582eb90c096b9c0a6f79c6fdaa03597c648e143adf0339c3839d8a1cca4f48` |
| `scripts/quiescence-host-adapter.py` | 200,385 | `1fbf53c9cde518072f09f64f4ae4ccc01511fde0f13c7a2db327d1c4631059a4` |
| `scripts/quiescence-package-manifest.json` (new) | 1,023 | `9824537e7ea7b1ed0870c6789de2c1eba5fe9e983946df232cf0633fd0a89cfe` |
| `scripts/tests/rollback-release.test.py` | 613,687 | `3fb3a0341c5ce70d7034e7c790ee1be461e5a1c6226b6aa525492cc12b03ca5a` |
| `docs/operations/ROLLBACK_RUNBOOK.md` | 88,087 | `b16ed5dafcf7cc512d1d4407ad6d25de43fe641529133f1fa3965214541479f0` |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | 47,257 | `1419d43b90a4421930e2465c52264d4ae3434b9156d82d51a5b938dc3d38b1ec` |
| `docs/release/GATE_3E_CANONICAL_PACKAGE_ARCHITECTURE_EVIDENCE_2026-12-20.md` | self (reported externally after write) | self (reported externally after write) |

All modified/new files use LF source line endings; no unintended encoding or whitespace changes were introduced.

---

## 15. Remaining blockers and next authorization boundary

**Not established by this task:**

- Native POSIX/Linux validation is not performed; three historical tests remain window-skipped.
- Production compatibility is not established: Production still has legacy helper `e111599...`, old adapter `4818191c...`, old library `0cc00d81...`, observed Coolify `4.7.13`, `keep=2` retention, and missing `previous_2`/1570 images; no Production files/settings were read or changed in this task.
- Production migration is not authorized; Gate 3D is not authorized; F-05 remains OPEN; OI-05 remains OPEN; Governance R-01 remains FAIL / NOT VERIFIED; R-02/MIG-01 repository/isolated only.
- Future Production migration requires separate authorization and: native POSIX isolated validation when a genuine Linux environment is available; Coolify 4.7.13 compatibility evidence (source/version/identity/retention/scheduler/cleanup audit + reviewed runtime profile + tests + independent review); retention decision/image-window remediation; owner trust/keyed authenticity and stronger verifier-independence decisions; legacy helper restriction/retirement and explicit recovery design; separate Production packaging/installation/migration authorization.

Stop after this report; no Production access, installation, retention change, cleanup, rollback, Git staging/commit/push, or deployment was performed.

---

## 16. Independent Gate 3E Review Remediation Update — Repository-Only (2026-12-20)

### 16.1 Scope and boundaries

Repository-only remediation responsive to the independent Gate 3E Architecture & Security Review. No Production, SSH, Coolify, Docker, WSL, Linux provisioning, CI/remote environment, database, Redis/BullMQ, Paymob, external network, GitHub, staging, commit, push, deployment, rollback, cleanup, retention, or migration operation occurred. No secrets, signing keys, HMAC keys, credentials, or personal data were introduced. Historical unrelated worktree changes were preserved.

### 16.2 Finding status table

| Finding | Final status | Evidence basis |
|---|---|---|
| F-02 — descriptor-less lifecycle acquisition | **CLOSED** | Repository code fixed; passing isolated regression tests prove descriptor-less manager/preflight/recovery/context rejection and read-only status no lifecycle side effects |
| F-03 — canonical self-artifact verification | **CLOSED** | Canonical invocation-path enforcement + descriptor-backed current-artifact reads in helper and adapter; noncanonical/symlink/replacement tests pass; docs state loaded-code limitation accurately |
| F-04 — cross-loader package metadata validation | **CLOSED** | Full manifest-bound metadata validated in helper-to-adapter and adapter-to-library directions; malformed/missing/mismatched metadata tests pass |
| F-05 — bounded artifact reads (review finding) | **CLOSED** | Helper descriptor read bounded by expected size+1 and 16 MiB maximum; oversized/truncated/inconsistent tests pass. Separate historical Gate 3C/Production finding also numbered F-05 (cleanup-pause/retention closure) remains OPEN |
| F-06 — strict JSON integer validation | **CLOSED** | Exact `type(value) is int` validation in helper/adapter package manifest validators; booleans/floats/numeric strings/invalid arrays tested and rejected |
| F-08 — lowest-level manifest writer policy | **CLOSED** | `write_json_atomic` enforces rollback-manifest schema policy for manifest-shaped JSON; direct schema-1 bypass test passes; generic JSON remains writable |
| F-01 — authenticity / verifier-independence trust anchor | **`RISK_ACCEPTED_TEMPORARILY` — NOT technical closure** | Owner explicitly temporarily accepts unkeyed SHA-256 residual risk; no digital signatures/HMAC/signing keys/external trust anchor implemented; does not establish authenticity against a same-trust-boundary privileged actor |
| F-07 — native POSIX validation | **OPEN — DEFERRED / NOT VERIFIED** | Status: `NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`; Windows mocks and three platform-conditional skips are not native POSIX proof |

**Overall remediation verdict: PARTIAL** (authorized repository fixes for F-02/F-03/F-04/F-05-read/F-06/F-08 complete and verified; F-01 is temporarily risk-accepted, not technically closed, and F-07 remains NOT VERIFIED / DEFERRED). This is not Production readiness or Production compatibility.

### 16.3 Implemented repository changes

- **F-02:** `QuiescenceManager.acquire` rejects descriptor-less legacy lifecycle requests and requires a sealed target descriptor v2 returned by trusted adapter preflight; `_bind_target_aware_context` rejects descriptor-less contexts on all lifecycle/lease boundaries; explicit recovery requires v2; `ProductionHostControlAdapter.preflight_target` raises on legacy/non-v2 context; public `make_quiescence_context` defaults to target-aware v2 requests; adapter CLI `_build_expected_context` builds target-aware v2 requests; read-only `status` remains non-mutating.
- **F-03:** Helper enforces canonical `__file__` path equals fixed helper path, rejects relative/traversal/noncanonical/symlink invocation components, and verifies exact canonical current bytes through the descriptor-backed bounded reader. Adapter enforces canonical `__file__` path equals fixed `ADAPTER_PATH`, rejects noncanonical/symlink invocation components, and reads its current artifact through `_read_verified_fixed_file_bytes`. Documentation explicitly states this does not prove already-loaded machine-code identity beyond fixed root-owned invocation/path trust.
- **F-04:** Helper validates adapter package format/schema version/package version/adapter+target contracts/manifest-schema read+write/state+evidence schemas/supported runtime profiles and active runtime-profile catalog against the manifest. Adapter validates compiled library embedded package format/version/contracts/manifest-schema read+write/state+evidence schemas/runtime profiles against the manifest before returning the module.
- **F-05 (review bounded-read):** Added `QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES = 16 MiB`; `_read_verified_artifact_bytes` accepts bounded `max_bytes`, stops at explicit limit, and rejects overflow; `_read_package_artifact_file` bounds reads to expected size+1 (and rejects manifest size above maximum) before unbounded buffering.
- **F-06:** Package manifest schema/version, contract integer fields, array members, artifact size require exact `type(value) is int`; booleans, integral/non-integral floats, numeric strings, and invalid integer-array members reject in helper and adapter validators.
- **F-08:** `write_json_atomic` detects rollback-manifest-shaped documents and enforces `assert_manifest_schema_writable` (schema 1 read-only rejected at lower layer); `write_manifest_atomic` continues full validation/atomic write; unrelated generic JSON still works.
- **F-01/F-07:** F-01 is `RISK_ACCEPTED_TEMPORARILY` (explicit temporary risk acceptance, not technical closure; no digital signatures/HMAC/signing keys/external trust anchor implemented); F-07 native POSIX validation remains OPEN / DEFERRED / NOT VERIFIED (`NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`).

### 16.4 Executed isolated validation evidence

| Command / check | Result |
|---|---|
| `python -X utf8 -B scripts/tests/rollback-release.test.py` | **`Ran 229 tests in 47.752s — OK (skipped=3)`**, exit 0 |
| Isolated audit-hook rerun (`%TEMP%\opencode\gate3e_remediation_audit_runner.py`, blocking socket/subprocess/os exec/spawn/Docker-socket/UNC open events) | **`Ran 229 tests in 47.605s — OK (skipped=3)`**, exit 0 |
| AST syntax check helper/adapter/test | `AST_OK` all three |
| Independent manifest validation/reproduction from exact helper/adapter bytes | `MANIFEST_VALID_OK 1023 290c19642ea69a7626ab142824ebaf7be30a8a05d50eeaf1e01befbddd9ff433` |
| `git diff --check` | exit 0 with only Git LF/CRLF warnings; no whitespace errors |

**229 tests total = 226 passed/executed, 3 historical Windows platform skips, 0 failures/errors.** Static AST inventory: `RollbackReleaseUnitTests` 102, `Phase0LegacyRestrictionTests` 16, `Phase1QuiescenceAwareIntegrationTests` 43, `Phase2TargetAwareCompatibilityTests` 34, `Phase2RemediationTests` 18, `CanonicalPackageArchitectureTests` 16 (6 new remediation regression tests). The same three historical Windows skips remain: `test_helper_lock_serializes_and_times_out`, `test_quiescence_symlink_and_path_traversal_rejected`, `test_status_refresh_path_traversal_and_symlink_attempts_fail_closed` (POSIX `flock`/symlink creation unavailable). No Production, Docker daemon, network, DB, Redis, Paymob, or external system was used.

### 16.5 Current post-remediation artifact hashes (section 14 records pre-remediation snapshot; superseded by §17.5 for current final artifacts)

| File | Final bytes | Final SHA-256 |
|---|---:|---|
| `scripts/rollback-release.py` | 425,292 | `db6a14fceceb4b24085733c70a29225d2eb1f74e42305dff9bded7efee3bab9c` |
| `scripts/quiescence-host-adapter.py` | 205,409 | `1b83993d9fa8bb51a137388175df577d71a5438e291a9d6d5308ed6c69f70cb8` |
| `scripts/quiescence-package-manifest.json` | 1,023 | `290c19642ea69a7626ab142824ebaf7be30a8a05d50eeaf1e01befbddd9ff433` |
| `scripts/tests/rollback-release.test.py` | 643,258 | `07feeb8f29a702317c86eff9c5abc1d75fd487488c425ed47af105c28633b176` |
| `docs/operations/ROLLBACK_RUNBOOK.md` | 92,468 | `8982e409da036564189c8a4791cba0ab6ab9c70e0656dd95fefeb98af4f180d1` |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | 50,436 | `870c26b8bc7bed8743b1af9b3d48605753625cc682de17663a77e65f1a608e2e` |
| `docs/release/GATE_3E_CANONICAL_PACKAGE_ARCHITECTURE_EVIDENCE_2026-12-20.md` | self (hash reported externally after write) | self (hash reported externally after write) |

### 16.6 Remaining blockers and authorization boundary

- **F-01 `RISK_ACCEPTED_TEMPORARILY` — explicit temporary risk acceptance, NOT technical closure:** owner temporarily accepts the unkeyed SHA-256 residual risk against a same-trust-boundary actor who can replace package artifacts and manifest together. No digital signatures, HMAC, signing keys, or external trust anchor are being implemented; authenticity is not technically established.
- **F-07 OPEN / DEFERRED / NOT VERIFIED:** `NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`; native Linux/POSIX validation was not performed; native POSIX `flock`, symlink/hardlink, ownership/mode, `O_NOFOLLOW`, and replacement behavior remain unverified; Windows mocks and skipped tests are not native proof.
- Historical Gate 3C/Production finding **F-05 remains OPEN** (no Production-enforceable cleanup pause/retention closure); OI-05 OPEN; Governance R-01 FAIL / NOT VERIFIED; R-02/MIG-01 repository/isolated only; Gate 3D NOT AUTHORIZED; Production compatibility NOT ESTABLISHED; Production migration BLOCKED / NOT AUTHORIZED.
- Installed Production legacy helper/adapter/library were not accessed or changed; no Production packaging migration, installation, deployment, commit, push, stage, Docker, DB, Redis, Paymob, or GitHub operation was performed.
- Stop after reporting remediation evidence; no commit, Docker, GitHub, deployment, or Production migration authorization is granted.

---

## 17. Residual Findings Remediation Update — F-05, F-06, F-08 (Repository-Only, 2026-12-20)

### 17.1 Scope and finding status

Repository-only remediation of the three residual findings from the independent Gate 3E re-review. No Production, SSH, Coolify, Docker, WSL/Linux, external network, GitHub, database, Redis/BullMQ, Paymob, deployment, rollback, cleanup, retention, migration, staging, commit, or push operation occurred. No new files were added (existing `scripts/quiescence-package-manifest.json` was regenerated from exact helper/adapter bytes). F-01 is recorded as `RISK_ACCEPTED_TEMPORARILY` (explicit temporary risk acceptance, not technical closure; no digital signatures/HMAC/signing keys/external trust anchor implemented); F-07 remains OPEN / DEFERRED / NOT VERIFIED (`NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`); historical Production F-05 remains OPEN.

| Finding | Final status | Evidence |
|---|---|---|
| F-02 | **CLOSED** (retained) | No regression; target descriptor v2 lifecycle acquisition remains enforced |
| F-03 | **CLOSED** (retained) | No regression; canonical self-artifact path/descriptor checks remain enforced |
| F-04 | **CLOSED** (retained) | No regression; cross-loader metadata validation remains enforced |
| F-05 — bounded artifact reads | **CLOSED** | Helper and adapter package-artifact reads both enforce manifest expected-size-plus-one and 16 MiB hard cap with measured read-limit regression tests |
| F-06 — strict rollback manifest types | **CLOSED** | Package and rollback manifest numeric/Boolean fields require exact types; field-by-field coercion rejection tests pass |
| F-08 — manifest writer policy | **CLOSED** | All public live-manifest write APIs enforce schema and full structural policy at shared lowest writer boundary; direct API-by-API matrix passes |
| F-01 | **`RISK_ACCEPTED_TEMPORARILY` — not technical closure** | Owner explicitly temporarily accepts SHA-256 residual risk; no digital signatures, HMAC, signing keys, or external trust anchor implemented |
| F-07 | **OPEN — DEFERRED / NOT VERIFIED** | `NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE` |
| Historical Gate 3C/Production F-05 | **OPEN** | Separate from review bounded-read F-05; unchanged |

**Overall remediation verdict remains PARTIAL** because F-01 temporary risk acceptance is not technical closure and F-07 remains NOT VERIFIED / DEFERRED. This is not Production readiness or compatibility.

### 17.2 Implemented residual fixes

- **F-05:** Adapter added `PACKAGE_ARTIFACT_MAX_BYTES = 16 MiB`, `_bounded_package_artifact_read_limit(role, entry)` validating strict non-negative integer declared sizes and rejecting over-limit sizes before reading, and updated `_read_verified_fixed_file_bytes` with `expected_size` support and bounded `os.read` at most `max_bytes` (expected+1). `_verify_canonical_package_artifacts` now passes per-role expected+1 limits and expected sizes for adapter, helper, and library. Helper bounded reader was tightened to never read beyond `max_bytes`, validate `expected_size`, reject over-limit/truncated/oversized content, and preserve descriptor `O_NOFOLLOW`/fstat identity/metadata/hash checks. Helper manifest validator rejects artifact sizes over 16 MiB.
- **F-06:** Added strict manifest value matching (`_manifest_strict_value_matches`) and exact-type validation in `validate_manifest_data`: exact int schema version, exact positive int `coolify_application_id`, exact int v2 policy integer fields (`total_retained_deployments`, `previous_deployments_retained`, `tags_per_deployment_per_service`, `required_coolify_non_current_tags`, `history_query_limit`), exact bool policy field (`rollback_policy_independent_of_coolify_retention`), strict retention integer fields (`previous_deployments_retained`, `total_retained_deployments`, `required_coolify_non_current_tags`, `configured_docker_images_to_keep`), exact bool `host_prune_guard.safe`, exact int deployment IDs, and exact bool `required_files_verified`. `_make_quiescence_context_internal` deployment ID and target-descriptor integer fields no longer coerce strings/floats/booleans. Non-manifest Coolify metadata parsing retains `_positive_int`/`_non_negative_int` string handling for existing API compatibility.
- **F-08:** Manifest write-policy boundary centralized in `write_bytes_atomic` before parent directory creation or atomic replacement, so all public writers (`write_bytes_atomic`, `write_text_atomic_safe`, `write_json_atomic`, `write_manifest_atomic`) are covered. Registered/canonical production manifest paths fail closed; schema 1 is rejected (`manifest_schema_read_only`); schema 2 is fully structurally validated via `validate_manifest_data`, not merely schema-version-checked; partial/invalid manifest-shaped content is rejected; unregistered manifest-like destinations fail closed for manifest markers/invalid content; unrelated generic JSON/text/bytes remain writable; content-addressed evidence archives under `evidence/manifest-<sha16>.json` remain writable for `preserve_manifest_snapshot` only when filename prefix matches content SHA-256 and path is not a registered/canonical live manifest.

### 17.3 Exact isolated test evidence

| Command | Result |
|---|---|
| `python -X utf8 -B scripts/tests/rollback-release.test.py` | **Exit 0 — `Ran 232 tests in 49.984s — OK (skipped=3)`** |
| Isolated audit-hook rerun (`%TEMP%\opencode\gate3e_residual_audit_runner.py`, blocking socket/subprocess/os exec/spawn/Docker-socket/UNC open events) | **Exit 0 — `Ran 232 tests in 51.015s — OK (skipped=3)`** |
| AST syntax check helper/adapter/test | `AST_OK` all three |
| Independent package-manifest validation/reproduction | helper/library/adapter sizes and SHA-256 match generated manifest; `MANIFEST_VALID_OK` |
| `git diff --check` | Exit 0 with only Git LF/CRLF warnings; no whitespace errors |

**232 tests total: 229 passed/executed, 3 historical platform skips, 0 failures/errors.** Static inventory: `RollbackReleaseUnitTests` 102, `Phase0LegacyRestrictionTests` 16, `Phase1QuiescenceAwareIntegrationTests` 43, `Phase2TargetAwareCompatibilityTests` 34, `Phase2RemediationTests` 18, `CanonicalPackageArchitectureTests` 19 (3 new residual regression tests). The same three historical Windows skips remain (`test_helper_lock_serializes_and_times_out`, `test_quiescence_symlink_and_path_traversal_rejected`, `test_status_refresh_path_traversal_and_symlink_attempts_fail_closed`; POSIX `flock`/symlink creation unavailable). No Docker/Production/external service was used.

### 17.4 Measured F-05 read-limit evidence and F-06/F-08 regressions

- **F-05 instrumented reader test:** for a 10-byte expected artifact with expected-size-plus-one reader limit 11 bytes (missing `st_size` forces bounded read loop instrumentation): exact artifact read **10 bytes** succeeds; expected+1 artifact read **11 bytes** then rejected; oversized artifact below 16 MiB read **11 bytes** (never beyond expected+1) then rejected; truncated artifact read **9 bytes** then rejected. Per-role adapter verification capture asserts max/expected pairs: adapter `(len+1, len)`, helper `(len+1, len)`, library `(len+1, len)`. Invalid expected sizes (`None`, `-1`, `1.0`, `True`, `"10"`, `3.5`) and expected sizes >16 MiB reject before reading. Helper/library/adapter exact-size reads succeed with digest/size intact.
- **F-06 matrix:** tests reject boolean/integral-float/non-integral-float/numeric-string/null for `coolify_application_id`; same invalid matrix for policy integers (`total_retained_deployments`, `previous_deployments_retained`, `tags_per_deployment_per_service`, `required_coolify_non_current_tags`, `history_query_limit`), retention integers (`previous_deployments_retained`, `total_retained_deployments`, `required_coolify_non_current_tags`, `configured_docker_images_to_keep`), and deployment entry `deployment_id`; reject `1`/`0`/`1.0`/`0.0`/`"true"`/`"false"`/null for policy boolean and retention `host_prune_guard.safe`; reject string/float/bool/null context deployment IDs; explicitly reject the seven previously accepted examples; schema 1 remains readable/read-only; valid schema 2 remains accepted.
- **F-08 API matrix:** schema 1 rejected through `write_bytes_atomic`, `write_text_atomic_safe`, `write_json_atomic`, `write_manifest_atomic` with destination bytes unchanged; valid schema 2 accepted through all four; malformed schema 2 rejected through all four with destination bytes unchanged; partial/ambiguous manifest payloads rejected; invalid JSON/manifest content fail closed; generic unrelated JSON (including status-like), text, and binary writes succeed; `preserve_manifest_snapshot` archives schema-1 bytes to content-addressed evidence path while live schema-1 manifest remains unchanged and cannot be rewritten.

### 17.5 Current final artifact hashes and sizes

| File | Bytes | SHA-256 |
|---|---:|---|
| `scripts/rollback-release.py` | 431,419 | `42604b68e11d21a4c9de36a90f07e409f20560a515ae6dcdc8bdb57d92043ba7` |
| `scripts/quiescence-host-adapter.py` | 207,675 | `cbbfff3ff65bb89296d616c83226fd45ca52363bf3181ac7cb320372b35b08fb` |
| `scripts/quiescence-package-manifest.json` | 1,023 | `4468dcd34e9bc6d1a18f81c162dba3c602bacbe08be90bc112c90e8e531e3f52` |
| `scripts/tests/rollback-release.test.py` | 667,867 | `9c3e8708cc8dc28d4d13c5a461cd2104973fac56271e5f58fcfdee58d5ee2191` |
| `docs/operations/ROLLBACK_RUNBOOK.md` | 94,030 | `70ffcce1e364f13195da408f910b8573cbcd2136bbb490bc89f7b91235686136` |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | 51,493 | `5a44d02e742780c3aaa2e1292f9a07d46de6e6985589d991dbe96e50148625d3` |
| `docs/release/GATE_3E_CANONICAL_PACKAGE_ARCHITECTURE_EVIDENCE_2026-12-20.md` | self (hash reported externally after write) | self (hash reported externally after write) |

### 17.6 Preservation and authorization boundary

No Production compatibility, Production readiness, installed Production package compatibility, Coolify 4.7.13 compatibility, retention/image availability, legacy Production helper safety, native POSIX behavior, or migration authorization is claimed. F-01 `RISK_ACCEPTED_TEMPORARILY` (explicit temporary risk acceptance, not technical closure; no signatures/HMAC/signing keys/external trust anchor); F-07 OPEN / DEFERRED / NOT VERIFIED (`NOT PERFORMED — NATIVE LINUX ENVIRONMENT UNAVAILABLE`); historical Production F-05 OPEN; OI-05 OPEN; Governance R-01 FAIL / NOT VERIFIED; R-02/MIG-01 repository/isolated only; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED. No commit, push, Docker, GitHub, deployment, rollback, cleanup, retention, DB, Redis, Paymob, or external network operation was performed.
