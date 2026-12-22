# P8-10 — Redacted Verified Improvements Summary

**Historical review date:** 2026-12-15
**Document type:** Redacted summary of historical Production-host re-measurement and owner-authorized release verification
**Status of this document:** Local draft candidate — not approved for publication, Git commit, or distribution
**Original report:** Detailed historical P8-10 evidence report retained separately and unchanged

---

## 1. Purpose, Scope, and Historical Context

This document summarizes the historical P8-10 task: **Re-measure and record verified improvements** for the CourtZon release-readiness Phase 8 work. The original review compared the historical P8-01 baseline with the deployed application, then documented the owner-authorized P8-02 frontend release and subsequent Production-host measurement.

The original report contains two distinct historical periods:

- **Sections 1–16:** the pre-deployment baseline record, when the optimized build had not been released and P8-02 improvements could not be claimed as Production-verified.
- **Sections 17–24:** the subsequent owner-authorized release and post-deployment measurement record.

This summary preserves that sequence. It does not replace the original report, revalidate its raw artifacts, or establish current Production readiness.

## 2. Historical Baseline and Pre-Deployment Status

Before the owner-authorized deployment:

- P8-10's initial verdict was **PARTIAL**, with official plan status **BLOCKED**.
- P8-02 improvements were **NOT RUN / BLOCKED** on Production because the optimized build was not deployed.
- The deployed Production baseline was unchanged versus P8-01 across bundle sizes, compression, HTTP transfer, and asset identity.
- There were **zero Production-verified improvements** at that baseline.
- The only measured transfer differences were explained by a blocked refresh request and transient logo/resource observations, not by optimization.
- No issue was closed, downgraded, or modified at that stage; the historical 79-item active debt inventory was preserved.
- Phase 8 acceptance was **NOT MET** at that historical point.
- No Git, container, infrastructure, deployment, database, queue, session, or payment changes were performed by the baseline re-measurement itself.

## 3. Measurement Methodology and Evidence Boundaries

- Measurements were performed on the Production host using isolated measurement environments and a comparable lab methodology to P8-01.
- The analysis compared exact deployed asset bytes, estimated compression outputs, actual HTTP transfer, browser Resource Timing, and headless-browser lab observations.
- Browser measurements used desktop and mobile emulation without CPU or network throttling; warm reload and client-side navigation samples were smaller than cold-run samples.
- Historical sample counts recorded in the original report: desktop cold measurements **n=5**; mobile cold measurements **n=5**; warm reload measurements **n=3**; client-navigation measurements **n=3**.
- The historical measurements are **lab-only observations**, not field telemetry or performance guarantees.
- The isolated environments prevented access to internal services and credentials; no login, session creation, non-GET business traffic, payment activity, or database/queue mutation was performed.
- Raw supporting artifacts were retained separately on the Production host and were not embedded in the original report; they are not represented as independently available in this summary.

## 4. Owner-Authorized Post-Deployment Measurement

Following the instrumentation documented in the original report, an owner-authorized P8-02 release was performed through the official release and deployment mechanism, limited to the reviewed frontend optimization files. The release did not perform schema, seed, secret, Redis, payment, or data changes; no rollback was required or executed.

**Historical P8-10 report findings (not a new verification or authorization):** The historical P8-10 report records a source-review verdict of PASS and all release-readiness gate checks passing before commit/push/deploy, including exact ten-file scope, clean staged diff, no secrets/PII/temp artifacts, branch/remote consistency, official release procedure identification, rollback image availability, and deployment access. Previous deployment images were retained for rollback; no rollback was required or executed.

After deployment, P8-10 was repeated against the new Production deployment:

- P8-10 was recorded **DONE** after the authorized release and verification.
- Deterministic bundle, compression, HTTP transfer, browser JS transfer, and lazy-splitting changes were classified as **Production-verified**.
- Lab timing observations were classified with overlap/outlier/variance qualifications and were not promoted to performance guarantees.
- Post-deployment smoke: **10/10** public route loads returned HTTP 200, with zero page errors, console errors, or asset HTTP failures, and no blank pages.
- Measurement runs: desktop **5/5** and mobile **5/5** HTTP 200; warm reload **3/3**; client navigation **3/3**.
- Protected and authenticated runtime scenarios remained **NOT RUN**.

## 5. Deterministic Verified Improvements

The following deterministic changes were measured on the post-release deployment against the P8-01/pre-deployment baseline:

| Metric | Baseline | Post-release | Change |
|---|---:|---:|---:|
| Initial JS raw | 1,365,712 B (23 files) | 762,651 B (18 files) | **-44.16%** |
| Initial JS gzip-9 | 334,351 B | 213,770 B | **-36.06%** |
| Initial JS brotli-5 | 311,472 B | 200,657 B | **-35.58%** |
| Initial CSS raw | 101,361 B | 101,361 B | unchanged |
| Initial combined raw | 1,467,073 B (24 files) | 864,012 B (19 files) | **-41.11%** |
| Initial combined gzip-9 / brotli-5 | 352,978 / 328,467 B | 232,397 / 217,652 B | **-34.16% / -33.74%** |
| Initial JS asset count | 23 | 18 | -5 files (**-21.74%**) |
| Initial asset count (JS + CSS) | 24 | 19 | -5 files (**-20.83%**) |
| Entry bundle raw | 720,310 B | 416,447 B | **-42.19%** |
| Entry gzip-9 / brotli-5 | 201,249 / 184,713 B | 108,633 / 99,281 B | **-46.02% / -46.25%** |
| Entry HTTP wire | 236,058 B gzip | 128,382 B gzip | **-45.61%** |
| Eager i18n bundle raw | 440,568 B | 148,437 B | **-66.31%** |
| Eager i18n gzip-9 / brotli-5 | 59,593 / 55,511 B | 34,991 / 33,202 B | **-41.28% / -40.19%** |
| Eager i18n HTTP wire | 74,507 B gzip | 42,753 B gzip | **-42.62%** |
| All `/assets` raw | 5,063,014 B (359 files) | 4,775,687 B (366 files) | **-5.68%** |
| All `/assets` gzip-9 / brotli-5 | 1,238,962 / 1,166,844 B | 1,214,495 / 1,145,353 B | **-1.97% / -1.84%** |
| Initial-set HTTP transfer | 416,545 B | 273,671 B | **-34.30%** |
| HTML transfer (br / identity) | 2,217 / 7,886 B | 2,143 / 7,484 B | **-3.34% / -5.10%** |
| Browser JS transfer median (desktop/mobile) | 463,300 B | 328,177 B | **-29.17%** |
| Normalized decoded transfer reduction | — | — | **-590,533 B (-19.00%)** |
| Warm cached decoded | 2,361,560 B | 1,771,027 B | **-590,533 B (-25.01%)** |

Definitions matter: raw sizes are deployed-file bytes; compression estimates are gzip-9/brotli-5 estimates; HTTP wire transfer is actual served transfer; browser transfer and decoded figures are separate Resource Timing/browser metrics and are not interchangeable.

## 6. Inconclusive Measurements, Trade-Offs, and Observations

### Lazy-loading trade-off (accepted, not a regression)
- Lazy JS raw: **+315,734 B (+8.78%)**.
- Lazy JS gzip-9: **+96,114 B (+10.85%)**.
- Cause: `recharts` and `WithdrawalPage` were moved out of the initial entry into lazy chunks.
- Landing JS resources increased **33 → 38**, while JS transfer decreased **135,123 B (-29.17%)**. On a common full-image basis, total transfer decreased **135,123 B (-7.36%)**, matching the JS reduction.
- All `/assets` raw still decreased **-5.68%**; this trade-off was classified as accepted, not as a regression.

### Inconclusive and variable observations
- **P8-02-T2:** remained **Open / Low / inconclusive**; `/login` navigation form median increased **+20 ms** (179 ms vs 159 ms) on **n=3** samples with overlapping ranges, same single lazy-chunk pattern; no reproducible regression was established and the item was not closed.
- During the **pre-deployment baseline**, a warm reload decoded reduction of **-25.17%** was classified **Inconclusive** because it arose from cached-resource Resource Timing variation while JS/CSS transfer was unchanged and the small total-transfer delta was attributable to the blocked refresh request.
- By contrast, the post-release warm cached decoded reduction of **-25.01%** was counted as a deterministic cached-byte reduction attributable to the smaller entry/i18n resources with zero transfer change.
- Desktop/mobile LCP, FCP, TTFB, DCL, and Load movements were within overlapping ranges or showed outliers and were reported as lab observations rather than guarantees. In particular, post-release desktop LCP **-9.11%** was **Inconclusive** due to overlapping ranges/outlier; mobile LCP median was unchanged (**0 ms**) with an outlier run.
- Cold post-release runs omitted the splash WebP image from Resource Timing in **8/10** runs versus **3/10** baseline runs; omitted bytes were **794,622 B**. Raw total browser-transfer figures therefore showed about **-50.67% desktop / -50.65% mobile**, but those percentages were **not counted as optimization**; normalized common full-image transfer delta was **-135,123 B (-7.36%)**, matching the JS transfer reduction.
- Optional logo SVG aborts occurred in **0/10** post-release runs versus **3/10** baseline runs; no HTTP asset failures or blank screens were observed.
- The pre-deployment baseline's small total-transfer differences (about -366 B desktop / -955 B mobile) were explained by the blocked refresh request and transient logo abort, not by optimization.
- **No deployment-attributable regression was confirmed; no rollback was required or executed.**

## 7. Lazy-Loading, i18n, and Chart Verification

- **WithdrawalPage:** UI/API markers were absent from the initial entry after release and a separate lazy withdrawal chunk was present; public routes did not request the chunk in observed runs. **Protected withdrawal runtime was NOT RUN.**
- **i18n:** the eager i18n bundle no longer contained full registry metadata markers; compact generated defaults remained in the initial i18n module. Public translation fallback behavior and nonblank public rendering were observed by smoke checks. Full Arabic/visual UAT was **NOT RUN**; parity tests were recorded from the earlier P8-02 verification and were not rerun in the release operation.
- **Historical P8-02 verification evidence:** The earlier P8-02 Production-host verification reported `generate-i18n-defaults --check`, typecheck, and build PASS; focused tests 21/21; and full frontend suite 197 files / 1,786 tests PASS, including translation parity across 6 locales. These results were not rerun in the P8-10 release/re-measurement operation; local tests were NOT RUN.
- **Charts:** `recharts` markers were absent from the initial entry and present in a lazy chart chunk; public measured routes did not request the chart chunk. **Protected chart/dashboard/AdminDashboard runtime was NOT RUN.**
- Dynamic public navigation to `/login` fetched a single lazy chunk in all 3 navigation runs; no missing chunks, failed imports, blank screens, page errors, or console errors were observed on public routes.
- These are bundle/static/smoke observations and do not constitute protected-route or full application-runtime verification.

## 8. Historical Issue and Technical-Debt Status

### Pre-deployment baseline (Sections 1–16)
- No issue was closed, modified, upgraded, downgraded, or removed.
- Historical 79 canonical active debt items were preserved; P8-02 improvements were **NOT RUN / BLOCKED**.

### Post-deployment status recorded by P8-10
- **TD-13 (High — uncommitted working-tree dependence): CLOSED / RESOLVED 2026-12-15.** The ten reviewed P8-02 frontend files were released through the owner-authorized operation, built/deployed from the pushed state, and verified healthy.
- **P8-02 main optimization / P8-01-F2 main:** recorded as **Production-verified** within the historical post-deployment measurement.
- **P8-01-F2 residual:** remains **Open / Low**.
- **P8-02-T1:** remains an **accepted trade-off**.
- **P8-02-T2:** remains **Open / Low / inconclusive**.
- **TD-14 umbrella and P8-01-F1 / F3 / F5 / F2-residual / OI-10:** remain **Open**; evidence updated only, with no closure or severity change.
- **All other active canonical items** (legacy TD/OI except TD-13, QPF-01..13, BRF-01..11, PLF-01..07, A11Y6-01..16, RSP-01..05, ELM-01..08): remained **unchanged / Open**, with zero closures and zero severity changes from P8-10.
- **Historical active canonical debt count at P8-10:** **78** (from the prior 79-item snapshot after TD-13 resolved): **Critical 1 / High 6 / Medium 40 / Low 30 / Informational 1**.
- The historical 79-item P8-09 snapshot was preserved; the 78 count was the P8-10 historical count and is not the current count.

## 9. P8-10 Historical Acceptance Assessment

As recorded at the time of the original P8-10 report:

- **P8-10 task:** **DONE** (**10/10** Phase 8 tasks complete).
- **Overall progress recorded:** **80/100 (80%)**.
- **Phase 8 state:** **IN_PROGRESS**.
- **Phase 8 acceptance:** **NOT MET** at that historical point because Critical/High items remained open even though performance/UX was measured, P8-02 was verified, and remaining debt was recorded.
- TD-13 was the only issue resolved by the P8-10 release; Phase 9 remained gated and not started.

## 10. Current Governance Status and Historical/Current Distinction

The following current statuses are derived from the current authoritative release-progress, technical-debt, and outstanding-issues records and are separate from the historical 2026-12-15 P8-10 assessment:

- **F-05:** OPEN
- **R-01:** FAIL / NOT VERIFIED
- **OI-05:** OPEN — the 2026-12-16 closure is preserved as historical status and was superseded by the later 2026-12-20 reconciliation
- **R-02:** PASS — repository/isolated scope only
- **MIG-01:** PASS — repository/isolated scope only
- **Production migration:** NOT PERFORMED — BLOCKED / NOT AUTHORIZED
- **Gate 3D:** NOT AUTHORIZED
- **P10-F04:** OPEN

Current authoritative records also record:

- **Phase 8 acceptance:** **MET — 2026-12-16**, with remaining technical debt recorded.
- **Current active canonical debt:** **67** items — **Critical 0 / High 0 / Medium 36 / Low 30 / Informational 1**.
- The current active count reflects later remediation/closure activity after P8-10; it does not retroactively change P8-10's historical 78-item count.

Historical/current distinction:
- P8-10's historical **Phase 8 acceptance NOT MET** statement describes 2026-12-15 and must not be rewritten to include later events.
- Phase 8 acceptance becoming **MET** on 2026-12-16 does not imply that every P8-04 or other residual finding was fixed or that all debt was closed.
- Repository-only or isolated-scope statuses are not Production verification, and no Production migration occurred.

## 11. Unresolved Documentary/Governance Discrepancy

The authoritative records contain a currently unresolved documentary/governance discrepancy:

- **Release-progress record (`COURTZON_RELEASE_PROGRESS.md`):** records Phase 8 acceptance as **MET on 2026-12-16** with remaining technical debt recorded.
- **Technical-debt record (`TECHNICAL_DEBT.md`, TD-16):** remains **OPEN**, records BRF-01 as RESOLVED/CLOSED on 2026-12-16, retains BRF-02/03/05/06 residual items, and contains wording that remediation is required before "critical problems resolved" can be claimed.
- **Outstanding-issues record (`OUTSTANDING_ISSUES.md`, OI-12):** remains **OPEN**, records BRF-01 closure, and contains wording that Phase 8 acceptance was **not met pending remediation** of BRF-02/03/05/06.

This summary preserves these source statements as an **unresolved documentary/governance discrepancy**. It does not choose one record to invalidate another, resolve the conflict silently, or invent a governance decision.

## 12. Evidence Limitations and NOT RUN Items

The following material limitations remain explicit:

- Measurements were **lab-only**; no CrUX, RUM, or field data were used.
- **Lighthouse** was not used.
- **No real mobile devices** were used; mobile measurements were viewport/DPR/UA emulation.
- **No CPU/network throttling** was applied.
- **Protected/authenticated runtime routes** were **NOT RUN**.
- **WithdrawalPage lazy runtime and chart/dashboard/AdminDashboard runtime** were **NOT RUN**.
- **Service-worker cold install/update and PWA migration** were **NOT RUN**.
- **Full P8-06 accessibility, P8-07 responsive, and P8-08 error/loading/empty-state regression re-audits** were **NOT RUN**; their historical findings remained open.
- **Local builds, tests, lint, CI, backend tests, and E2E** were **NOT RUN** during the release/re-measurement tasks.
- **Cloudflare/Coolify UI logs** were **NOT RUN / not accessed**.
- **Raw supporting artifacts** were retained separately on the Production host, are not embedded in the report, and must not be represented as independently available or revalidated by this summary.
- Arabic/visual UAT and physical-device/screen-reader UAT were **NOT RUN**.
- No current Production readiness or compatibility verification is established by this summary or the historical lab measurements.

## 13. Redaction and Publication Limitations

This summary intentionally excludes:

- Public/private IP addresses.
- Domains, hostnames, URLs, and remote repository URLs.
- Container, image, deployment, commit, tag, or UUID identifiers.
- Asset filenames that identify specific deployment artifacts.
- Artifact hashes and internal fingerprints.
- Absolute host paths, mount paths, volume paths, or raw artifact locations.
- Repository, deployment-control, host-access, and rollback commands or procedural steps.
- Internal topology, host setup, access details, and network isolation mechanics.
- Privileged operational commands and procedures.
- Credentials, tokens, private keys, passwords, personal information, emails, or phone numbers.

This document is a **local draft summary candidate only**. It is not publication approval, does not authorize Git publication, and does not replace the original restricted report. Any publication requires independent review and explicit owner/security approval.

**Document status:** DRAFT — LOCAL ONLY — PENDING INDEPENDENT REVIEW AND OWNER/SECURITY APPROVAL
