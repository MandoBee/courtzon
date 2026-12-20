# CourtZon Live — Gate 3C Stage 2 Quiescence Implementation & Isolated Validation Evidence — 2026-12-19

| Field | Value |
|---|---|
| Document | `docs/release/GATE_3C_STAGE2_QUIESCENCE_IMPLEMENTATION_EVIDENCE_2026-12-19.md` |
| Scope | Gate 3C Stage 2 owner-authorized **repository-only quiescence implementation and isolated validation**; synthetic fake adapters/verifiers only; no Production operations |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch / HEAD | `fix/courtzon-live-phase1` / `6d7f8404f1faaaa20b43ca62ae3029f1eaafed08` (40 chars, exact preflight match) |
| Authoritative design | `docs/release/GATE_3C_STAGE1_CLEANUP_QUIESCENCE_INVESTIGATION_2026-12-19.md` (preserved unchanged) |
| Implementation status | **Gate 3C Stage 2 isolated synthetic suite PASS — 102/102 tests (0 failed/errors/skipped)**; repository-only; default adapters unavailable; no real host quiescence adapter implemented/enabled; uncommitted/unstaged |
| Production status | **No Production access/changes or host quiescence performed**; Production helper installation, real Stage 3 host adapter, Coolify/Docker/cron/process operations, and independent Production verification remain pending separate authorization |
| Final classifications | **Gate 3C Stage 2: PASS — repository/isolated implementation level only**; **F-05: OPEN**; **R-01: FAIL / NOT VERIFIED**; **R-02: PASS — repository/isolated only**; **MIG-01: PASS — repository/isolated only; Production migration not performed**; **OI-05: OPEN**; **Gate 3C Stage 3: NOT AUTHORIZED**; **Gate 3D: NOT AUTHORIZED** |

---

## 1. Exact files modified and rationale

Only the authorized rollback implementation/test/documentation files plus the new Stage 2 evidence report were changed. The historical Stage 1 report, Gate 3A/2.8/2.7 reports, release progress, and unrelated worktree entries were not modified.

| File | Stage 2 change / rationale |
|---|---|
| `scripts/rollback-release.py` | Added repository-level quiescence state machine, legal/illegal transition validation, durable schema-v1 state/evidence persistence with atomic temp+fsync+replace, exact previous-state archival/collision protection, exclusive owner lock retained across `HELD`, freshness/lease/ownership checks, structured independent evidence and post-rollback/release evidence validation, narrow `QuiescenceControlAdapter` and `IndependentQuiescenceVerifier` interfaces with default-unavailable/fail-closed implementations, acquisition/drain orchestration with partial-compensation failure classification, owner-only release and explicit recovery protocol, stale/corrupt state recovery behavior, and fail-closed destructive `restore --apply` guard integration. Existing Gate 3B/2.6/2.7 behavior, manifest validation, tag/image retention validation, helper lock, status/status-refresh, sync/verify/select/render-restore preserved. |
| `scripts/tests/rollback-release.test.py` | Added 25 focused Stage 2 tests (suite now 102 tests) using fake adapters/verifiers and temporary synthetic filesystem/inventory fixtures; updated the existing pre-up revalidation integration test to inject synthetic verified quiescence fakes; retained all 77 prior tests. |
| `docs/operations/ROLLBACK_RUNBOOK.md` | Documented Stage 2 repository-only contract/scope, state transition table, legal transitions/invariants, adapter/verifier contract/default-unavailable behavior, independent evidence requirements, acquisition/drain/release/recovery expectations, destructive `restore --apply` fail-closed guard, dry-run/status compatibility, exact limitations, no Production host quiescence performed, and honest F-05/R-01/OI-05/Gate 3C Stage 3/Gate 3D status. |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | Recorded Gate 3C Stage 2 repository-only implementation/isolated suite result, state machine/adapter/evidence/fail-closed contract summary, destructive restore default fail-closed behavior, no Production host quiescence implemented/performed, and preserved F-05 OPEN/R-01 FAIL/MIG-01 partial/OI-05 OPEN/Gate 3C Stage 3/Gate 3D NOT AUTHORIZED. |
| `docs/release/OI-05_RETENTION_REGRESSION_REMEDIATION_2026-12-18.md` | Updated current scope/status table and appended §8 Stage 2 repository-only implementation/validation record (25 new tests, 102/102 isolated, synthetic-only, no Production host quiescence, statuses preserved). Historical sections unchanged. |
| `docs/release/GATE_3C_STAGE2_QUIESCENCE_IMPLEMENTATION_EVIDENCE_2026-12-19.md` | New uniquely named Stage 2 evidence report (this document). |

Post-change file SHA-256 values:

| File | Bytes | SHA-256 |
|---|---:|---|
| `scripts/rollback-release.py` | 328,393 | `0cc00d81c2c184bad9385d7f0334bfd742e57474e5d50a48a94d9c3da1c5fde5` |
| `scripts/tests/rollback-release.test.py` | 236,262 | `6ca9628f1556bc2712937c5355ceb5ab1c834a941f6e8ee82bfdad68f732e8c6` |
| `docs/operations/ROLLBACK_RUNBOOK.md` | 53,811 | `fda11509da5e9e938e72fed392cd06ab01997f8d8c143ad7f97079e6edc1e09b` |
| `docs/release/DEPLOYMENT_GOVERNANCE.md` | 27,543 | `f71e1600a2233ab32539a6f079310d2c224fb7fdbc91cbf8443c9a50aee81392` |
| `docs/release/OI-05_RETENTION_REGRESSION_REMEDIATION_2026-12-18.md` | 33,360 | `15dc41ab908e658bd9b4b794d3008dbaaf62efe944846a1b67cbcd7eeb5ceedf` |

Report path: `docs/release/GATE_3C_STAGE2_QUIESCENCE_IMPLEMENTATION_EVIDENCE_2026-12-19.md`. The exact report SHA-256 is emitted in the final Gate 3C Stage 2 response after completion (a file's own SHA-256 cannot be embedded in its bytes without changing that hash).

---

## 2. State machine implementation and transition table

Implemented constants/states in `scripts/rollback-release.py`:

`IDLE`, `ACQUIRING`, `DRAINING`, `VERIFYING`, `HELD`, `RELEASING`, `RECOVERY_REQUIRED`, `FAILED`.

Legal transitions (`QUIESCENCE_LEGAL_TRANSITIONS`), enforced by `_validate_quiescence_transition` / `_transition_quiescence_state`:

| From | Legal targets |
|---|---|
| `IDLE` | `ACQUIRING` |
| `ACQUIRING` | `DRAINING`, `FAILED`, `RECOVERY_REQUIRED` |
| `DRAINING` | `VERIFYING`, `FAILED`, `RECOVERY_REQUIRED` |
| `VERIFYING` | `HELD`, `FAILED`, `RECOVERY_REQUIRED` |
| `HELD` | `RELEASING`, `RECOVERY_REQUIRED` |
| `RELEASING` | `IDLE`, `RECOVERY_REQUIRED` |
| `RECOVERY_REQUIRED` | `RELEASING` (explicit operator recovery only) |
| `FAILED` | `RELEASING`, `RECOVERY_REQUIRED` (explicit operator recovery only) |

All other transitions (for example `IDLE -> HELD`, `ACQUIRING/DRAINING/VERIFYING -> HELD`, `HELD -> IDLE`, `RELEASING -> HELD`, `RECOVERY_REQUIRED -> IDLE/ACQUIRING`, `FAILED -> HELD/ACQUIRING`) raise `QuiescenceTransitionError` and are covered by tests.

Invariants implemented/verified:

1. **HELD only after complete independent evidence:** `VERIFYING -> HELD` occurs only after acquisition/collection steps and `validate_quiescence_evidence` pass; missing/running/restarting/unexpected/conflicting container state, missing host identity, unsafe restart policy, running/unaccounted process, undrained/pending/timeout cleanup, unverified/in-flight Docker operations, missing/inactive host gate, ungated old schema-1 cron, unknown actor, stale/future/conflicting/invalid-digest evidence, non-separate verifier, or boolean-only proof fails acquisition before `HELD`.
2. **Partial acquisition never HELD:** durable intent is `ACQUIRING`; failure after intent calls `compensate_partial_acquisition`; clean compensated failures enter `FAILED`, ambiguous/uncompensated/compensation-failed failures enter `RECOVERY_REQUIRED`. Neither is `HELD`.
3. **Ambiguity fails closed:** corrupt state/evidence, stale/expired lease/state, ownership mismatch, unexpected process/container, adapter unavailable/disabled, unverified transition all refuse rollback and move/report non-`HELD` recovery state where safely possible.
4. **Stale state never valid:** `HELD` requires current schema/integrity hash, `lease_expires_at`/`last_verified_at` freshness, valid fresh bound evidence and matching owner/host/acquisition; expiry/freshness failure transitions to `RECOVERY_REQUIRED` and refuses rollback (no silent renewal).
5. **Only verified owner releases:** release requires the active manager instance lease, exact acquisition ID/owner/host, persisted `HELD` ownership match, lease freshness and critical-section completion; wrong owner/acquisition is rejected before any adapter action and without mutating the valid state.
6. **Release requires successful post-critical-section verification:** independent post-rollback evidence must verify critical-section completion, exact protected image refs/IDs/observed IDs and healthy running frontend/backend containers using those exact refs/IDs; missing/invalid evidence refuses release and persists `RECOVERY_REQUIRED`.
7. **Failed release enters RECOVERY_REQUIRED:** adapter release exception, independent release verification failure, invalid post evidence, missing critical confirmation, persistence failure on `IDLE` save (where recovery persistence succeeds), and release crashes leave non-`IDLE` durable state (`RECOVERY_REQUIRED` or `RELEASING`) and nonzero refusal; never false `IDLE`/success.
8. **No silent restart/renewal:** a new manager/process has no active lease and cannot verify/release/assume an old acquisition; owner lock is retained across `HELD`; on process death lock disappears and a later acquisition refuses and converts stale non-IDLE state to `RECOVERY_REQUIRED` instead of adopting/renewing it.
9. **Concurrent acquisition rejection:** owner lock serializes acquisition attempts; a live holder blocks contenders; a second manager cannot succeed while a lock/state exists.
10. **Auditable transitions:** every transition appends `from`, `to`, UTC timestamp, reason, actor, acquisition ID to `transition_history`; every persisted state has a SHA-256 `state_integrity_hash`; prior state exact bytes are archived before replacement.

---

## 3. Adapter interfaces and default behavior

No real host/Coolify/Docker/cron/process implementation was added or enabled. All external effects are represented by narrow explicitly injected interfaces:

### `QuiescenceControlAdapter` (control/orchestration contract)

Methods: `ensure_available`, `host_identity(context)`, `prevent_new_cleanup_admission(context)`, `verify_control_plane_stopped(context)`, `verify_host_cleanup_gates(context)`, `inspect_cleanup_processes(context)`, `drain_admitted_cleanup(context)`, `verify_docker_operations_complete(context)`, `verify_no_unaccounted_cleanup_actors(context)`, `compensate_partial_acquisition(context, failed_state, reason)`, `release_cleanup_gates(context)`.

Each observation method must return a non-empty structured object (a boolean/`{"success": true}` alone is rejected as an adapter observation; final proof is independently validated evidence).

### `IndependentQuiescenceVerifier` (separate verification contract)

Methods: `ensure_available`, `verify_quiescence(context, observations)`, `verify_post_rollback(context, *, protected_images, container_states)`, `verify_release_complete(context, release_observations)`.

The verifier identity in evidence must be distinct from the operation owner (`verifier_not_separate`), must be marked independent, must have method/source metadata, and must not declare `source = control_operation` (`verifier_source_untrusted`); this prevents the untrusted control operation from being accepted as its own proof.

### Default behavior

`get_active_quiescence_control_adapter()` and `get_active_quiescence_verifier()` return `UnavailableQuiescenceControlAdapter` / `UnavailableQuiescenceVerifier`, whose `ensure_available`/methods raise `QuiescenceAdapterUnavailableError`. There is no CLI flag to inject or bypass adapters. Therefore the repository Stage 2 destructive `restore --apply` path fails closed before any destructive action when no explicit verified adapter is supplied. Tests inject fake adapters/verifiers only.

---

## 4. Independent evidence schema

Implemented schema version `1`, evidence hashes via canonical JSON SHA-256 (`evidence_hash`), and structured validators (`quiescence_evidence_errors` / `validate_quiescence_evidence`, `post_rollback_evidence_errors` / `validate_post_rollback_evidence`, `release_evidence_errors` / `validate_release_evidence`).

### Acquisitions/HELD evidence (`court_quiescence_verification`)

Required coverage/validation includes:

- `schema_version`, `evidence_type`, `acquisition_id`, `target` exact context binding (project/role/deployment/commit/manifest SHA-256/protected refs/image IDs/expected host gates), `host_identity` exact expected host binding (hostname/boot ID and safe fields), `owner` exact acquisition owner binding, `verified_at` strict UTC freshness (`max 300s`, future skew `60s`; stale/future rejected), `result = VERIFIED`, `evidence_hash` 64-hex canonical integrity match.
- `verifier`: identity/method/source safe tokens, `independent is True`, verifier identity distinct from owner, source not `control_operation`.
- `coolify_containers`: complete expected/observed inventory, matching IDs/names/image refs/image IDs, no missing/unexpected duplicates/conflicts, observed containers exited/stopped with `running=false`, `paused=false`, `restarting=false`, `restart_policy` in `{no, unless-stopped}`, restart suppression evidence present; global `restart_suppression` requires verified/automatic restart blocked/external watchdog absent/policies map matching every expected container.
- `cleanup_processes`: complete inventory, empty running/unaccounted lists, expected-absent verified, inspected sources non-empty/safe.
- `drain`: complete drained state, no timeout, pending empty, valid completion timestamp, non-negative quiet period, non-empty evidence, every previously admitted cleanup entry drained/completed with safe ID.
- `host_gates`: complete inventory, active gate entries with safe absolute path/gate type/64-hex SHA-256 covering all expected gates; unknown actors empty; `old_schema1_rollback_sync` treatment object requires path/presence/gated=`true`/treatment in `{gated_by_host_gate, updated, disabled}` (ungated old cron rejected).
- `docker_operations`: daemon reachable, cleanup operations complete, in-flight empty, valid inventory hash, non-empty evidence.
- `unaccounted_cleanup_actors`: empty.
- Unknown/invalid shape, missing evidence, conflicting host/owner/target, stale/future timestamp, bad schema/type/result, invalid evidence hash, unsafe token/path/injection strings all fail closed; no boolean `success=true` acceptance.

### Post-rollback evidence (`court_post_rollback_verification`)

Required: common host/owner/acquisition/target/verifier/freshness/hash/schema binding plus `critical_section_completed = true`; `protected_images` frontend/backend exact refs/image IDs and observed image IDs matching expected; `container_verification` frontend/backend running/status=`running`/healthy=`true`/exact image ID/config image matching protected refs. Missing/invalid protected image or container verification refuses release.

### Release evidence (`court_quiescence_release_verification`)

Required: common binding/schema/freshness/verifier/hash plus `release_action_completed = true`, `gates_released` exact expected gate paths acquired by this acquisition, `gates_remaining = []`, `no_cleanup_admission_control_left = true`. Wrong/missing/remaining gates or non-independent verifier refuses release.

Evidence files/metadata are stored under root-only `quiescence/evidence/` with safe path checks rejecting traversal, symlinks and directory escapes; safe token/path regex validation rejects shell metacharacters/NUL/newline inputs; validation never executes values.

---

## 5. Acquisition and drain behavior

Implemented `QuiescenceManager.acquire(context)`:

1. Validates normalized target context (project, role, deployment ID, commit, manifest SHA-256, protected frontend/backend refs/image IDs, expected host gates) and required adapter/verifier availability.
2. Validates host identity from the control adapter before durable intent.
3. Acquires exclusive owner lock, loads state (corrupt state is archived/replaced by `RECOVERY_REQUIRED` and refused; existing non-IDLE state is refused; stale abandoned non-IDLE state is converted to `RECOVERY_REQUIRED` rather than adopted).
4. Generates acquisition ID (`acq-<32 hex>`) and owner identity (role/identity/instance ID/PID/UID/process start/boot ID), persists `IDLE -> ACQUIRING` durable intent with full target context.
5. Invokes control adapter `prevent_new_cleanup_admission` and validates structured observation; persists `ACQUIRING -> DRAINING`.
6. Invokes ordered contract steps: `verify_control_plane_stopped`, `verify_host_cleanup_gates`, `inspect_cleanup_processes`, `drain_admitted_cleanup`, `verify_docker_operations_complete`, `verify_no_unaccounted_cleanup_actors`; all must return structured non-empty objects.
7. Persists `DRAINING -> VERIFYING`; calls independent verifier `verify_quiescence` with observations; validates complete fresh bound evidence; stores evidence with exact-byte collision protection; revalidates evidence freshness/fields.
8. Persists `VERIFYING -> HELD` with `held_at`, `last_verified_at`, `lease_expires_at`, evidence digest/path; retains exclusive owner lock handle across `HELD`; returns lease bound to manager instance/acquisition/owner/host/context/evidence.
9. On exception after intent, calls `compensate_partial_acquisition`; clean compensated result records `FAILED` with compensation evidence/failed state; otherwise/ambiguity records `RECOVERY_REQUIRED`; original failure is raised nonzero. If persisting failure state also fails, raises `QuiescencePersistenceError` fail closed. Process interruption (`BaseException`/crash) leaves durable non-IDLE state and owner lock released by OS context.

No real stop/drain/process/cron action is executed; all are synthetic contract methods/fakes in tests. The real destructive critical section is not entered before durable verified `HELD`.

---

## 6. Release and recovery behavior

### Release (`QuiescenceManager.release`)

1. Validates active manager lease/owner/acquisition before touching adapters (wrong-owner/wrong-acquisition rejected without adapter calls/state mutation).
2. Loads state; requires `HELD`, persisted ownership/acquisition/host match, fresh lease/state.
3. Requires `critical_section_completed is True`, structured valid post-rollback evidence (see §4), and exact protected refs/IDs/container verification.
4. Persists `HELD -> RELEASING` with release start/post-evidence hash; calls `release_cleanup_gates` contract and independent `verify_release_complete`; validates release evidence exact released/remaining/no-control-left.
5. Stores release evidence; persists `RELEASING -> IDLE` with release metadata (acquisition ID/owner/completion/critical confirmation/post-evidence hash/release-evidence hash/result `RELEASED`), clears active fields, releases owner lock handle.
6. Any active-owner failure (missing/invalid post evidence, critical not confirmed, adapter/verifier failure, invalid release evidence, stale state, persistence failure on final IDLE) is persisted as `RECOVERY_REQUIRED` where safely possible (or remains durable `RELEASING` on hard crash/persistence failure), releases owner lock where safe, returns/raises nonzero, and never reports `IDLE`/success. Wrong-owner/wrong-acquisition rejection leaves the valid HELD state untouched.

### Recovery/crash safety

- `mark_recovery_required(lease)` transitions active `HELD`/`RELEASING` etc. to `RECOVERY_REQUIRED`, persists reason, releases owner lock handle.
- `explicit_recovery(acquisition_id, confirmation, operator_identity)` requires exact `QUIESCENCE_RECOVERY_CONFIRMATION`; wrong confirmation refused; works from `RECOVERY_REQUIRED`, `FAILED`, `RELEASING` and converts stale `HELD`/`ACQUIRING`/`DRAINING`/`VERIFYING` through `RECOVERY_REQUIRED` then explicit release verification to `IDLE` (corrupt state with unavailable persisted context converts to `RECOVERY_REQUIRED` but refuses automatic release/manual intervention required). Never automatically declares recovery success.
- Crash after durable intent/partial acquisition leaves non-IDLE state; new acquisition refuses (and converts stale abandoned state to `RECOVERY_REQUIRED`), no silent lease renewal/adoption. Crash after `HELD` with owner lock disappearance similarly refuses adoption and enters `RECOVERY_REQUIRED`; explicit operator recovery required. Crash during release leaves durable `RELEASING` or `RECOVERY_REQUIRED`; never false `IDLE`.
- Lease expiry/freshness failure transitions to `RECOVERY_REQUIRED` and refuses rollback; no auto-resume/renewal. Clock/future evidence is rejected by freshness/future-skew validation.

---

## 7. Rollback guard integration

`_cmd_restore_locked` in `scripts/rollback-release.py`:

- Creates target quiescence context with project, selected role, deployment ID, commit, actual manifest SHA-256, protected frontend/backend retained refs/image IDs, default expected host gate paths.
- For `restore --apply`, creates `QuiescenceStateStore` under `state_dir/quiescence` (or explicit `args.quiescence_state_dir` for tests) and `QuiescenceManager` using active default/injected adapters; acquires verified `HELD` lease before `revalidate_restore_target` and `docker compose up`.
- Adds quiescence acquisition/evidence metadata to restore evidence; after final revalidation calls `verify_held_for_rollback` immediately before destructive compose-up (refuses absent/disabled adapter, stale/corrupt/wrong-owner/wrong-acquisition/ambiguous/unverified state; no compose-up).
- After existing post-up identity/health/frontend/backend checks, independently inspects protected retained refs via `inspect_image` and ensures observed IDs match manifest; builds protected images/container states; calls independent verifier `verify_post_rollback`; calls owner-only `release` with `critical_section_completed=True`; only then writes restore PASS evidence and returns 0. Quiescence release failure turns restore result into FAIL/nonzero and leaves recovery state.
- On exception after quiescence acquisition, attempts to persist `RECOVERY_REQUIRED` via `mark_recovery_required` (records recovery error if persistence fails), writes restore FAIL evidence, and raises nonzero.
- Dry-run `restore` without `--apply` returns plan without touching quiescence adapters/state (advisory only; no permission to rollback). Read-only `status` and `status-refresh` never acquire/release quiescence/store quiescence evidence and remain available; `status-refresh` tests explicitly patch manager/store methods to assert zero calls. `restore --apply` is the only destructive path and has no alternate CLI bypass flag (existing CLI behavior otherwise preserved; Stage 2 compatibility impact: apply requires verified injected adapter/HELD, default unavailable fails closed).

---

## 8. Test results

### Isolation environment

- Existing local image `python:3.12-alpine` only (no build/pull/tag/image mutation).
- Disposable container `cz-gate3c-stage2-test`, `--rm`, `--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, `--user 65534:65534`, `--pids-limit 128`, `--memory 256m`, `--cpus 1`, `/tmp` tmpfs `rw,noexec,nosuid,nodev,mode=1777,size=64m`.
- Only read-only bind mounts: `scripts/rollback-release.py` and `scripts/tests/rollback-release.test.py`; no Docker socket, no host writable repository mount, no `.env`/credentials, no Production/external network.
- Host-side timeout 120s; test command `python3 -B /repo/scripts/tests/rollback-release.test.py -v`.

### Counts

| Metric | Result |
|---|---:|
| Discovered tests | **102** (77 prior + 25 new Stage 2) |
| Passed | **102** |
| Failed | **0** |
| Errors | **0** |
| Skipped | **0** |
| Runtime | **1.813s** (`Ran 102 tests in 1.813s — OK`) |
| Exit code | **0** |

Static checks: Python AST parse **AST_PARSE_OK** for source/test; test discovery count **102**; `git diff --check` exit **0** (only expected LF/CRLF Git warnings).

### Coverage summary

- **State machine:** legal/illegal transition table, complete acquisition route/history/evidence validation, `HELD` only after full evidence, concurrent acquisition rejection via owner lock/timeout, old lease adoption refusal, wrong-owner/wrong-acquisition rejection, stale-state recovery transition, recovery-required flows.
- **Acquisition:** complete fake acquisition; missing/running/restarting/unexpected/conflicting container inventory; missing host identity/adapter unavailable; restart policy/suppression failure; cleanup process running/unaccounted; undrained/pending/timeout cleanup; Docker operation/inventory failure; missing/inactive host gate; old schema-1 ungated; unknown actor; stale/future/conflicting/missing/invalid-digest evidence; boolean-only/same-owner/non-independent verifier; partial acquisition clean compensation `FAILED` vs compensation failure `RECOVERY_REQUIRED`.
- **Durability:** atomic temp/fsync/replace failure preserving prior state/no temp leftovers; exact previous-state archive/archive collision/no overwrite; permission failure; lock timeout no writes; process interruption leaving non-IDLE state; corrupt state conversion to `RECOVERY_REQUIRED` with exact archive; corrupt evidence recovery; symlink/directory/evidence/path traversal rejection; idempotent evidence store/release, no silent lease renewal (state bytes/timestamps unchanged on verify); stale/expired lease no renewal.
- **Release:** correct-owner success to `IDLE` with release metadata/evidence; wrong-owner/wrong-acquisition rejection without adapter calls/mutation; missing post evidence; invalid protected image; invalid container health; critical section not confirmed; partial release adapter failure; invalid release evidence; simulated release `IDLE` save failure; hard release crash leaving `RELEASING`; explicit confirmation required and explicit recovery to `IDLE`; no false `IDLE`.
- **Rollback integration:** destructive apply refused without adapter (no revalidate/compose-up/state); stale guard refusal before compose-up with recovery state; corrupt state refusal before revalidate/compose-up; wrong acquisition lease refusal; full successful apply with independent evidence acquisition, guard, post-rollback verification, release `IDLE` and PASS evidence; dry-run without quiescence; status/status-refresh without quiescence acquisition/release.
- **Security:** malicious container ID/path/verifier injection rejected; subprocess/Docker/image execution mocks assert zero calls for valid and invalid quiescence paths; no shell interpolation; path traversal/symlink rejection; boolean `success=true` not trusted; secret-like extra context fields not persisted/leaked into state/evidence; tests use fakes only with no Docker/Coolify/systemd/cron host command execution.

---

## 9. Race-condition coverage

| Race/crash scenario | Stage 2 coverage |
|---|---|
| Scheduled/manual/queued cleanup path contract | Acquisition requires `prevent_new_cleanup_admission` structured observation, stopped control-plane inventory, host gate active/old-cron gating, drain complete, Docker ops complete, no unknown actor; fake failure/mutation tests prove refusal before `HELD` and no compose-up. |
| Cleanup already admitted / drain not complete | `drain` evidence requires prior entries completed/drained, pending empty, timeout false, quiet period/evidence; failure tests reject and never reach `HELD`. |
| Manual cleanup/request during rollback | Destructive restore guard only proceeds with verified `HELD`; default unavailable adapter fails closed; queued/contract control-plane stop checked in independent evidence; actual Production UI/API isolation remains Stage 3 host adapter work (not claimed done). |
| Concurrent rollback/acquisition | Exclusive owner lock retained across `HELD`; second manager times out during live acquisition and cannot verify/release old lease; lock timeout no writes tested. |
| Crash before/during/after acquisition | Process interruption leaves non-IDLE state; new acquisition refuses and converts stale non-IDLE state to `RECOVERY_REQUIRED`; partial compensation `FAILED`/`RECOVERY_REQUIRED` tested; no silent adoption. |
| Crash after `HELD` / lock owner disappearance | New manager after simulated lock loss cannot adopt old lease; stale `HELD` -> `RECOVERY_REQUIRED`; explicit operator confirmation required to release; tested. |
| Crash during release | Hard `RELEASING` state persists, no false `IDLE`; explicit recovery required; simulated final IDLE save failure -> `RECOVERY_REQUIRED`; release failure adapter/verifier paths -> `RECOVERY_REQUIRED`; tested. |
| Host/worker restart / stale lock / lease expiry / clock skew | Persistent owner lock + durable non-IDLE state; stale/expired lease refuses and enters recovery; future-dated/stale evidence rejected; no auto-release/renewal; explicit recovery only. Actual host restart/worker restart behavior depends on future Stage 3 adapter/host implementation and is not Production-verified here. |
| Cleanup between final verification and compose-up | Restore integration acquires HELD before revalidation and calls `verify_held_for_rollback` immediately before compose-up; stale/guard failure tests prove no compose-up; post-up independent protected ref/container verification required before release. Actual external Coolify quiescence enforcement remains Stage 3 host adapter work. |
| Release failure after rollback | Release verifies post evidence/release evidence before `IDLE`; failures persist `RECOVERY_REQUIRED`/nonzero, restore evidence FAIL; no false success claim. |

---

## 10. Security checks

- Inclusive code never executes evidence values; `validate_quiescence_evidence`/post/release validators reject shell metacharacters/newlines/unsafe paths and no code builds subprocess/shell commands from evidence/context fields.
- Tests patch `subprocess.run`, `docker_capture`, `docker_check`, `run_image_file`, `run_image_shell` with assertion failures across invalid and valid quiescence acquisition/release; all pass with zero calls. No host Docker socket path is accessed by quiescence code/tests.
- State/evidence paths reject `..`, symlink components, symlink state/evidence/lock files, directory escape from evidence dir, collisions and symlink lock paths; files are created `0600` with `0700` directories; atomic temp cleanup tested.
- Independent verifier identity must differ from owner; boolean responses/only-success objects rejected; all required structured evidence fields validated; evidence hash mismatch rejected; stale/future/conflicting/target-mismatch rejected.
- Secret-like extra context keys (`password`, `token`) are normalized out and verified absent from persisted state/evidence.
- State/evidence errors do not include secrets; reports contain synthetic host/container identifiers only, no credentials/secrets/personal data.

---

## 11. Worktree baseline preservation

| Item | Preflight | Final |
|---|---|---|
| Repository / branch / HEAD | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` / `6d7f8404f1faaaa20b43ca62ae3029f1eaafed08` | same exact HEAD/branch |
| Total worktree entries | 38 | 39 (new Stage 2 report only) |
| Modified tracked | 16 | 16 |
| Untracked | 22 | 23 |
| Staged | 0 | 0 |
| Pre-existing 37 baseline entries | preserved | preserved unchanged |
| Stage 1 report prior entry | present, hash `7defd813e3dce20d3a5878bdcea1fb419d37cd24daa561866edb158a75c9a057` | unchanged, same hash |
| Authorized rollback files | modified/untracked as expected | same statuses, only Stage 2 authorized edits |
| Unexpected repo artifacts (`.pyc`, `__pycache__`, temp/lock) | 0 | 0 |

No Production access/modification, Coolify/Docker host operations/socket, cron/systemd changes, DB/Redis/queue access, Paymob calls, deployment/rollback/restore/cleanup/image mutation, GitHub/remote operations, staging/commit/push/pull/merge/rebase/branch switch/reset/stash/clean, or secrets exposure occurred.

---

## 12. Remaining risks and unverified Production conditions

1. **No real host quiescence implementation/adapter:** Stage 2 intentionally provides only contract/interfaces/default-unavailable adapters and synthetic tests. No real Coolify container stop/restart, host cron gate, process enumeration/drain, Docker operation completion check, or container restart occurred. Production host quiescence was not performed.
2. **Default destructive CLI fails closed:** `restore --apply` with the repository Stage 2 helper (no injected Stage 3 adapter) refuses before `compose up`. A future owner-authorized Stage 3 implementation must supply and verify the real adapter/verifier and host integration before any Production rollback.
3. **Production topology/restart/actor conditions remain unverified in Stage 2:** single-host/single-app-container topology, Docker restart policies/no watchdog restarters, full host cron/systemd/upgrade-process inventory, old schema-1 cron gating/update, in-flight remote cleanup/Docker daemon completion behavior, and host privilege/root/Docker access were not re-inspected from Production. Existing Gate 3A evidence is historical read-only evidence only.
4. **Trust boundary:** raw host root/Docker-socket/SSH operators can bypass any stock Coolify/helper control; no Docker authorization plugin/access restriction is installed/authorized. Repository tests prove guard/evidence behavior under injected synthetic adapters, not resistance to host root compromise.
5. **F-05 remains OPEN:** repository contract/synthetic tests do not close F-05. Closure requires separately authorized Production host implementation, installation, controlled verification and independent evidence that all relevant cleanup actors are blocked and fail-closed behavior is operational.
6. **R-01 remains FAIL / NOT VERIFIED:** Production retention keep=2, missing `1570`/previous_2, and cleanup deleting previous aliases remain un-remediated; no retention remediation/deployment/cleanup-survival evidence exists.
7. **R-02/MIG-01/OI-05:** R-02 remains PASS repository/isolated only; MIG-01 remains PASS repository/isolated only with Production migration not performed; OI-05 remains OPEN; no release progress/phase acceptance/percentage updated; Gate 3C Stage 3 and Gate 3D remain NOT AUTHORIZED.
8. **Stage 2 compatibility impact:** callers invoking `restore --apply` without an explicitly authorized injected verified adapter will now fail closed; dry-run `restore`, status/status-refresh, sync/verify/select/render-restore behavior and all existing Gate 3B/2.7 regression tests pass unchanged.

**Final classifications:** Gate 3C Stage 2: **PASS — repository/isolated implementation level only**; F-05: **OPEN**; R-01: **FAIL / NOT VERIFIED**; R-02: **PASS — repository/isolated only**; MIG-01: **PASS — repository/isolated only; Production migration not performed**; OI-05: **OPEN**; Gate 3C Stage 3: **NOT AUTHORIZED**; Gate 3D: **NOT AUTHORIZED**.
