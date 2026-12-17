# B3 — G4 Linux Verification Remediation and Closure — 2026-12-17

**Status:** **B3 CLOSED — technical resolution (2026-12-17).**  
**P10-F04:** remains **OPEN** (B3 closure does not close P10-F04; B4/B5/B6 and remaining governance criteria remain outside this record).

## 1. Root cause (confirmed)

The failing step in all historical G4 runs was `G4 Node and shell tests` → `Run G4 Node tests as the default runner user`, annotation `Process completed with exit code 1.`

- GitHub Actions `actions/setup-node@v4` with `node-version: 22` places Node in the runner toolcache, e.g. `/opt/hostedtoolcache/node/22.23.5/x64/bin/node`.
- `backend/scripts/load-file-secrets.sh` resolves its hardened secret reader from the compiled trusted-bin default `/usr/local/bin:/usr/bin:/bin`; required-mode tests call this shell loader.
- In the GitHub-hosted Ubuntu runner, the runner image `install-nodejs.sh` runs `chmod -R 777 /usr/local/bin`; `/opt/hostedtoolcache/...` is also outside the trusted default. Trusted-bin validation therefore rejects `/usr/local/bin` as group/world-writable and cannot find `node` in the safe trusted directories.
- The exact failure reproduced as:
  - `ERROR: node is required for hardened secret reads` (when the toolcache path is outside trusted defaults); and
  - `ERROR: CZ_SECRET_TRUSTED_BIN contains an unsafe directory; trusted executable resolution is disabled` when `/usr/local/bin` (0777 on the runner) was included in the override.
- Historical authenticated job logs remained unavailable unauthenticated (`HTTP 403`); no historical G4 artifacts existed. The failure was reproduced directly in an isolated disposable environment and confirmed by the final GitHub Actions validation run.

## 2. Historical evidence reviewed

Workflow: `.github/workflows/g4-linux-verification.yml` (`G4 Linux Verification`, workflow ID `452596382`).

11 historical G4 runs failed on commits from `4a2e1074` through `80a41e86`, all at the node-tests step; all were push-triggered, attempt `1`:

- `49150826966` (`4a2e1074`) — node job `151197071740`, step #4
- `49151025352` (`9188cd79`) — node job `151197689014`, step #5
- `49440905528` (`9cc990b6`) — node job `152189797648`, step #5
- `49443169713` (`59727eb0`) — node job `152197480662`, step #5
- `49443636120` (`5d129fa0`) — node job `152199074529`, step #5
- `49855834409` (`4c245d87`) — node job `153627158359`, step #5
- `49893821675` (`57363664`) — node job `153761625908`, step #5
- `50048280716` (`24a76939`) — node job `154287838888`, step #5
- `50065665520` (`7100243a`) — node job `154347606575`, step #5
- `50073070390` (`731228a1`) — node job `154373428128`, step #5
- `50083950251` (`80a41e86`) — node job `154411811642`, step #5

The early backup-test assertion failures (`49855834409`/`49150826966`) were separate; the backup job passed in all later runs. The backup job also passed in the final validation run.

## 3. Changes

### `.github/workflows/g4-linux-verification.yml`

- `Run G4 Node tests as the default runner user`:
  - Creates a private (`mktemp -d`, mode 0700) directory under `$HOME`, copies the active `node` and `/usr/bin/env` into it, sets `chmod 755` on the copied files and exports `CZ_SECRET_TRUSTED_BIN="$secure_bin"`.
  - Runs both G4 Node test commands through the copied secure `node` binary.
  - Emits a concise failure annotation (up to 15 lines) on failure and exits with the original non-zero status; on success the step is silent as before.
  - Includes `scripts/tests/g4-workflow-trusted-node.test.mjs` in the first test command.
- `Run root-only descriptor tests`:
  - Creates a root-owned private directory under `/root` with `sudo mktemp -d` (0700), copies `node` and `/usr/bin/env` as root, sets `chmod 755` on the copies, passes `CZ_SECRET_TRUSTED_BIN` through `sudo env`, and invokes the copied secure `node` binary.
  - Emits failure annotations on non-zero exit; removes the temporary secure directory via `trap` on exit.
- No production Compose, production Dockerfile, database, seed, migration, or runtime application file changed.

### `scripts/tests/g4-workflow-trusted-node.test.mjs` (new regression test)

Parses `.github/workflows/g4-linux-verification.yml` with the existing backend `yaml` dependency and asserts:
- non-root G4 step creates a private `mktemp -d` directory under `$HOME`, copies active `node` and `/usr/bin/env` into it, exports `CZ_SECRET_TRUSTED_BIN="$secure_bin"`, and invokes `"$secure_bin/node" --test`;
- root-only step creates a root private directory, copies the same binaries, passes `CZ_SECRET_TRUSTED_BIN` through `sudo env`, and invokes `"$secure_bin/node" --test`;
- the regression test itself is included in the G4 node test command.

## 4. Verification

### Isolated reproduction (approved Production host; disposable; `--network none`; no Docker socket; read-only source mounts; synthetic fixtures only)

1. Baseline simulation with Node outside trusted dirs (`/opt/hostedtoolcache/node/22.23.5/x64/bin/node`, `/usr/local/bin` not containing node):
   - `node --test` first command: **96 tests, 87 pass, 6 fail, 3 skipped** — failures exactly `ERROR: node is required for hardened secret reads` in `file-secrets-loader.test.mjs`.
2. Simulation including runner-like `/usr/local/bin` mode `0777` and `CZ_SECRET_TRUSTED_BIN` containing `/usr/local/bin`:
   - Failed with `ERROR: CZ_SECRET_TRUSTED_BIN contains an unsafe directory; trusted executable resolution is disabled`.
3. Final secure-copy workflow simulation with `/opt/hostedtoolcache/...` mode `0777` and `/usr/local/bin` mode `0777`:
   - Non-root step: first command **97 tests, 94 pass, 0 fail, 3 skipped**; second command **46 tests, 42 pass, 0 fail, 4 skipped**.
   - Root-only step: **18 tests, 18 pass, 0 fail, 0 skipped**.
   - All tests passed; no source/DB/Redis/Production access; no Docker socket mounted.

### GitHub Actions validation (actual runtime)

- Workflow: **G4 Linux Verification**
- Run ID: `50136327288`
- Run URL: https://github.com/MandoBee/courtzon/actions/runs/50136327288
- Run number: `16`; event: `push`; branch: `fix/courtzon-live-phase1`; attempt `1`
- Commit SHA: `8422958f051d8f8c2a70991e3401ac0027ed445b`
- Status: **completed / success** (34s total)
- Jobs:
  - `G4 Node and shell tests` (job ID `154596738317`): **success** (30s)
  - `G4 backup isolation and TypeScript` (job ID `154596737767`): **success** (22s)
- Annotations: only the existing Node.js 20 deprecation warning for `actions/checkout@v4`/`actions/setup-node@v4`; no failure annotations.
- Authenticated raw logs remain inaccessible unauthenticated (`HTTP 403`); validation is based on the successful GitHub Actions run/job results and public job pages.

## 5. Closure and governance

B3 meets **Outcome A — Technical closure**:
- root cause confirmed by direct isolated reproduction and source evidence;
- smallest CI-only correction implemented;
- focused regression test added and passing;
- current-branch G4 Node Tests and G4 backup tests pass in actual GitHub Actions;
- correction committed and pushed.

**P10-F04 remains OPEN.** B3 closure does not close P10-F04; B4/B5/B6 remain out of scope. Phase 10 remains DONE 10/10, Acceptance MET, overall 100/100; Full-L4 remains BLOCKED / NOT RUN; Limited-5200 status unchanged.

## 6. Safety confirmation

No Production deployment, Coolify operation, production container/image change, Production database/Redis/queue operation, Paymob call, or production credential access occurred. Only CI workflow/test files and B3 release documentation were changed; all pre-existing unrelated worktree entries were preserved. No Docker resources belonging to the reproduction were left behind; no production containers/images/volumes/backups/rollback assets were deleted or modified.
