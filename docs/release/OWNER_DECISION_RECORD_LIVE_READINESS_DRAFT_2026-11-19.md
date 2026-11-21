# CourtZon Live — Owner Decision Record

> **DRAFT — NOT APPROVED. NO AUTHORIZATION IS GRANTED BY THIS DOCUMENT.**

| Field | Value |
|---|---|
| Document | `docs/release/OWNER_DECISION_RECORD_LIVE_READINESS_DRAFT_2026-11-19.md` |
| Status | **DRAFT — NOT APPROVED** |
| Prepared | 2026-11-19 |
| Prepared by | OpenCode — read-only drafting from local documentation |
| Branch / HEAD at drafting | `fix/courtzon-live-phase1` · `f1fc4d60518b63e68834de42071982427913575c` |
| Purpose | Capture the owner decisions required before any further Live read-only verification of UR-03 / UR-07 |
| Effect | **None.** This record is a blank decision form. It does not approve, authorize, or change any state. |
| Basis | Local governance/UAT records listed in §7 and the identity/readiness inventory delivered in session on 2026-11-19 |

---

## 1. Current status — recorded without change

| Item | Current status (recorded, unchanged) |
|---|---|
| Phase 6 | **5/10** |
| Phase 7 | **10 %** |
| Overall completion | **56 %** |
| UR-03 | **BLOCKED** |
| UR-07 | **BLOCKED** |
| W1 Gate Out | **NOT MET** |
| Test Constitution §5.5 Transition Gate | **NOT PASSED** |

No percentage, phase state, checklist status, blocker status or gate status is altered by this draft.

---

## 2. Authorization channels — strictly independent

Three separate decisions are required. **None is granted by this draft.**

| Channel | What it would permit | Default state | Decision required |
|---|---|---|---|
| **A — Live read-only wave** | A new read-only verification wave for UR-03 / UR-07 against Live | **NOT AUTHORIZED** | D-01 |
| **B — Option A+ deployment to Live** | Deployment of commit `f1fc4d60518b63e68834de42071982427913575c` to Live | **NOT AUTHORIZED** | D-12 |
| **C — Write-enabled UAT / §5.5 transition** | Any write scenario, account/role/permission change, or data mutation on Live | **NOT AUTHORIZED** — §5.5 gate **NOT PASSED** | D-14 |
| **D — Identity provisioning** | Creating an account, assigning roles/permissions, resetting credentials, suspending/unsuspending | **NOT AUTHORIZED** | Not requested in this draft |

Rules:

- Authorizing **A** does **not** authorize **B**, **C**, or **D**.
- Authorizing **B** does **not** authorize **C** or **D**.
- There is **no implicit transition** from W1 to write-enabled UAT.
- No identity availability, authentication method, or owner consent is assumed anywhere in this record.

---

## 3. Identity and readiness facts used as inputs

All entries below are **documented historical facts or explicit unknowns** — not current verifications.

| Actor / group | Documented facts | Current availability | Approval for this wave | Relevance |
|---|---|---|---|---|
| `qa.acc@courtzon.test` | `player` + `accountant`; 199 permissions; `platform.admin=false`; denied `/admin/dashboard` in the 2026-11-18 review | **NOT VERIFIED** | **None recorded** | Negative / direct-navigation denial only; cannot observe Quick Actions or Action Center |
| W1 `super_admin` session | Used for 119 read-only Live routes on 2026-11-14; dedicated Playwright profile | **NOT VERIFIED** | Historical W1 scope only | Positive dashboard only; multi-role status **NOT VERIFIED** |
| `TEST_ADMIN` / user 127 | `player` + cloned `org-admin`, org 35 / branch 21; historical Live API writes in 2026-10 | **NOT VERIFIED** | Historical test creation/use only | Org-scoped; not suitable for UR-03/UR-07 |
| `TEST_SUPERADMIN` / user 126 | `player` + `super_admin`, global scope; created 2026-10-05 on the Live database | **NOT VERIFIED** | **None recorded** | Only documented multi-role super_admin candidate for UR-07, subject to owner verification |
| `TEST_*` users 128–136 | Roles/scopes documented in `48_TEST_IDENTITIES_CREATED.md`; credentials deliberately not documented | **NOT VERIFIED** | Historical only | No platform scope; not suitable for UR-03/UR-07 |
| 16 QA accounts in `/admin/users` | 5 privileged global roles + 11 player-only; `active` as observed 2026-11-14; F-002 owner decision 2026-11-14 = keep active/unchanged | **NOT VERIFIED** | **Not automatically authorized** | Historical D4/W1 use only |
| D4 actor set (2026-11-11) | 6 actors / 36 read-only Live requests; 5 role grants at that time | **NOT VERIFIED** | Historical D4 scope only | Not reusable without a new decision |
| Dashboard-capable partial-permission actor | **No such identity is documented** | **NOT VERIFIED** | **None** | Required for a complete UR-03 positive/negative pair; currently **BLOCKED** |

No permission assignment is invented here. Where the source documents do not enumerate permission keys, this record states that they are not enumerated.

---

## 4. Owner decision fields — to be completed by the owner only

> Every field is intentionally blank. **No YES is pre-filled. No approval, availability, or authentication method is assumed.**

| # | Decision field | Owner entry |
|---|---|---|
| **D-01** | Authorize a **new Live read-only wave** for UR-03 / UR-07? | `[ ] YES  [ ] NO  [ ] DEFER`<br>Decision / date / scope: ______________________________ |
| **D-02** | **Named positive actor** for dashboard visibility / allowed actions | Name or user ID: ______________________<br>Documented roles: ______________________<br>Owner-confirmed current availability: `[ ] YES  [ ] NO`<br>Approval: ______________________________ |
| **D-03** | **Named negative actor** for denied direct navigation / unknown route | Name or user ID: ______________________<br>Expected denied surfaces: ______________________<br>Owner-confirmed current availability: `[ ] YES  [ ] NO`<br>Approval: ______________________________ |
| **D-04** | Is **`TEST_SUPERADMIN` (user 126)** approved **for consideration**, subject to current availability verification? | `[ ] YES  [ ] NO`<br>Owner-defined availability verification method (**no credential/OTP discovery**): ______________________<br>Decision after verification: ______________________ |
| **D-05** | **Authentication and OTP delivery method** | Owner-controlled method (describe without disclosing secrets): ______________________<br>Is any OTP request authorized at this stage? `[ ] YES  [ ] NO`<br>Session creation authorized only after D-01: `[ ] YES  [ ] NO` |
| **D-06** | **Frozen scenarios** | Include: ______________________________________________<br>Exclude: ______________________________________________<br>(UR-03: dashboard visibility, Quick Actions filtering, Action Center filtering, direct-navigation denial, unknown-route denial. UR-07: multi-role badge.) |
| **D-07** | **Frozen scope** — platform / organisation / branches | Platform only: `[ ] YES  [ ] NO`<br>Organisation IDs: ______________  Branch IDs: ______________ |
| **D-08** | **Frozen data boundaries** | GET-only / no business writes: `[ ] YES  [ ] NO`<br>Allowed read endpoints: ______________________________<br>Explicitly out of bounds: ______________________________ |
| **D-09** | **Evidence method** | Snapshots / accessibility snapshots / network classification / request IDs / no PII or secrets: `[ ] APPROVED  [ ] NOT APPROVED`<br>Storage location: ______________________________ |
| **D-10** | **Responsible person** | Name / role: ______________________  Backup: ______________________ |
| **D-11** | **Execution window** | Start (UTC): ______________  End (UTC): ______________  Stop conditions: ______________________ |
| **D-12** | Is **Option A+ deployment to Live separately authorized**? | `[ ] YES  [ ] NO  [ ] DEFER`<br>Target commit: `f1fc4d60518b63e68834de42071982427913575c`<br>Deployment window / approver: ______________________ |
| **D-13** | Confirmation regarding the **16 QA accounts** | Remain active and unchanged: `[ ] CONFIRMED`<br>Not automatically authorized for this or any future testing without a named decision: `[ ] CONFIRMED`<br>F-002 remains OPEN: `[ ] ACKNOWLEDGED` |
| **D-14** | **Write-enabled UAT / §5.5 transition authorization** | Default: **NOT AUTHORIZED**.<br>`[ ] LATER SEPARATE DECISION  [ ] NOT REQUESTED`<br>Gate §5.5 record (who/when/scope): ______________________ |
| **D-15** | Explicit exclusion of **payments, settlements, wallets and all financial mutations** | `[ ] CONFIRMED EXCLUDED` |
| **D-16** | Decision ID / effective date | ID: ______________  Effective from (UTC): ______________ |

---

## 5. Explicit prohibitions — in force regardless of any blank field

Until a completed and signed owner decision exists:

1. **No credential, password, OTP, session-token or secret discovery**, reproduction, export, or logging.
2. **No login attempts and no session creation** on Live.
3. **No Live access of any kind**, including browser navigation, API calls, or health/version probing for test purposes.
4. **No account creation** and **no role or permission changes**; no password reset, suspension, unsuspension, or deletion.
5. **No database access, SQL, migration, seed, backup/restore, or schema change** — local or Live.
6. **No payment, settlement, refund, wallet, booking, or other financial/business mutation.**
7. **No deployment**, Coolify action, Hostinger action, Docker rebuild/recreate, or production change.
8. **No modification** of application code, configuration, existing governance records, or existing evidence.
9. **No test execution**, no Git commit/push, no force operations, and no destruction of existing working-tree state.
10. **No implicit transition** from W1 read-only discovery to write-enabled UAT.

These prohibitions are not lifted by authorizing Channel A alone. Channel B and Channel C require their own explicit records.

---

## 6. Recorded owner approval — blank until completed by the owner

| Field | Owner entry |
|---|---|
| Decision ID | ______________________________________ |
| Owner name / role | ______________________________________ |
| Date and time (UTC) | ______________________________________ |
| Channels authorized | `A only` / `B only` / `A + B` / `none` — circle one: ______________ |
| Scope approved | ______________________________________ |
| Owner confirmation | `[ ] I have read this draft and the entries above are my decisions.` |
| Owner initials / signature | ______________________________________ |

**Until this block is completed by the owner, the document remains `DRAFT — NOT APPROVED` and grants no authorization.**

---

## 7. Evidence basis / traceability

| Source | Use |
|---|---|
| `docs/release/COURTZON_RELEASE_PROGRESS.md` — header, §33, §33.6, §33.7.1, §33.7.6, §37.1, §38.1, §38.2, §40 | Phase/percentage/gate status; UR-03/UR-07 blockers; QA account decision; Option A+ scope |
| `docs/release/COURTZON_TEST_CONSTITUTION.md` — §5.5, §6 | Transition Gate requirements and role/scope rules |
| `docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md` — §9, §10, Appendix B | Read-only method, exit gate NOT MET, tooling guardrails |
| `docs/release/E2E_SCENARIO_MATRIX.md` — §3.4c | D4 actor set and 2026-11-11 Live read-only execution |
| `docs/HANDOVER_CURRENT/48_TEST_IDENTITIES_CREATED.md`; `47_TEST_IDENTITY_CREATION_BLUEPRINT.md`; `49_TOURNAMENT_TEST_EXECUTION_PACK.md` | TEST_* identities, roles, scopes, historical creation and use |
| Identity/readiness inventory report delivered in session on 2026-11-19 | Consolidated classification of VERIFIED / NOT VERIFIED / BLOCKED / OWNER DECISION REQUIRED |

---

## 8. Preservation statement

This draft is a **new file only**. No database, application code, configuration file, existing governance record, Git history, Docker image, Live system, or deployment was created, modified, accessed, or deployed in preparing it. The working tree remains as recorded in §1 of the drafting metadata.

---

**DRAFT — NOT APPROVED — NO AUTHORIZATION GRANTED**
