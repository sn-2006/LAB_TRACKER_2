# Revised Implementation Roadmap

> **Phase renumbering (2026-11-18).** Documentation phases were inserted before implementation. Use this mapping:
>
> | Programme phase | Content | Section below |
> |---|---|---|
> | Phase 0 / 0.5 | Audit, architecture decision | `docs/audit/` (done) |
> | **Phase 1** | Requirements reconciliation and SRS | `docs/requirements/` (done) |
> | **Phase 2** | OOAD analysis & UML design models | `docs/design/` (done) |
> | Phase 3 | Safety net & structure | §1 below ("P1") |
> | Phase 4 | Security hardening | §3 ("P2") |
> | Phase 5 | DB migrations | §4 ("P3") |
> | Phase 6 | Agent API | §5 ("P4") |
> | Phase 7 | Agent core | §6 ("P5") |
> | Phase 8 | Shell adapters & launchers | §7 ("P6") |
> | Phase 9 | Teacher features | §8 ("P7") |
> | Phase 10 | Two-laptop validation | §9 ("P8") |
> | Phase 11 | Optional hardening | §10 ("P9") |
>
> The "P1…P9" labels below are the original work-package labels and are kept for cross-references.

Each phase ends with a review gate. No phase starts without your approval.
Every change block lists: **existing files affected · new files · reason · dependencies · risks · tests**.

```
P1 Safety net ─▶ P2 Security hardening ─▶ P3 DB migrations ─▶ P4 Agent API (backend)
                                                                    │
           P8 Two-laptop validation ◀─ P7 Teacher features ◀─ P6 Shell adapters + launchers ◀─ P5 Agent core
                    │
                    └─▶ P9 Optional hardening
```

Critical path for a working two-laptop demo: **P1 → P2 → P3 → P4 → P5 → P6 → P8**. P7 can overlap with P5/P6.

---

## 1. Phase 1 — Safety net and structure (no behaviour change)

### CH-1.1 Version control
- **Existing affected:** `.gitignore` (add entries, see §2)
- **New:** `.git/` (after you approve §2)
- **Reason:** Phase 0 found no rollback path
- **Dependencies:** your approval of the safe file list
- **Risks:** accidentally committing secrets or student data. Mitigated by the list and a `git status` review before the first commit
- **Tests:** `git check-ignore` on every `.env`, `lab_users/`, `sessions/`; secret scan of staged files

### CH-1.2 Backup of the live DB (performed by you)
- **New:** `docs/operations/backup-restore.md` (instructions only)
- **Reason:** later migrations touch live data
- **Risks:** none (read-only `pg_dump`)
- **Tests:** a restore into a scratch DB succeeds

### CH-1.3 Test harness + characterisation tests (**DEFERRED: requires separate approval, C6**)
> Creating `lab_tracker_test` and adding `supertest` are **not approved yet**. Until then, only tests using the built-in `node:test` runner without a database (pure functions, agent modules) may be planned.
- **Existing affected:** `backend/package.json` (add `"test"` script, `supertest` dev dep), *on approval only*
- **New:** `backend/test/helpers/test-db.js`, `backend/test/legacy-api.characterisation.test.js`
- **Reason:** lock in current behaviour before refactoring
- **Dependencies:** a separate DB `lab_tracker_test` (created by you or by a setup script you approve), `supertest`
- **Risks:** tests pointed at the real DB. Mitigated: the helper refuses any DB name not ending in `_test`
- **Tests:** every existing endpoint, happy path + main error codes, as they behave **today** (including known defects, marked `todo`)

### CH-1.4 Backend modularisation (pure move, identical behaviour)
- **Existing affected:** `backend/server.js` (reduced to entry point)
- **New:** `backend/src/app.js`, `src/config.js`, `src/db/pool.js`, `src/middleware/auth.js`, `src/middleware/error-handler.js`, `src/routes/{auth,lab,monitoring,attendance,legacy-student}.routes.js`, `src/services/*.js`, `src/repositories/*.js`
- **Reason:** testability, separation of concerns
- **Dependencies:** CH-1.3 green
- **Risks:** subtle behaviour drift. Mitigated: CH-1.3 tests must pass unchanged
- **Tests:** CH-1.3 suite; `npm start` smoke test

### CH-1.5 Housekeeping (move, never delete)
- **Existing affected:** `frontend/fix.py`, `test_track.sh`, `test_validation2.sh`, `a.c`, `dummy.txt`, `scripts/sessions/` move to `archive/` (git-ignored or tracked, your choice)
- **Reason:** obsolete or destructive scripts (`test_track.sh` runs `rm -f lab_users/<student-b>/*`)
- **Risks:** none if moved, not deleted
- **Tests:** none

## 2. Proposed safe Git file list (for approval — Git not initialised yet)

**Track:**
```
README.md  .gitignore  .env.example  backend/.env.example
backend/package.json  backend/package-lock.json  backend/server.js
frontend/package.json  frontend/package-lock.json  frontend/index.html  frontend/vite.config.js
frontend/src/App.jsx  frontend/src/main.jsx  frontend/src/index.css
db/schema.sql  scripts/config.sh  scripts/start_lab.sh  scripts/track_files.sh
test_prompt.sh  test_validation.sh  docs/**
```
(`test_track.sh`, `test_validation2.sh`, `frontend/fix.py`, `a.c`, `dummy.txt` go to `archive/` first, per CH-1.5)

**Ignore (add to `.gitignore`):**
```
node_modules/        (already)    .env  (already; also covers backend/.env, frontend/.env)
sessions/            (already)    *.log (already)
lab_users/           student work + generated rcfiles containing LAN addresses
scripts/sessions/    legacy artefact
frontend/dist/       build output
package-lock.json    root-level empty lockfile only (/package-lock.json)
.lab-agent/  archive/ (optional)
```

**Flag for your decision:** `db/schema.sql` line 70 contains a plaintext seed teacher password. If it is used anywhere real, change it (or move seeds out, per CH-3.1) **before** the first commit, since Git history keeps it permanently.

---

## 3. Phase 2 — Security hardening (backend, contracts unchanged)

| CH | Change | Existing affected | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|---|
| 2.1 | Mandatory `JWT_SECRET`, `CORS_ORIGINS`, honour `PGDATABASE` | `src/config.js`, `backend/.env.example` | — | TD-01, TD-38 | P1 | Existing teacher tokens invalidated (users log in again); **you must add `JWT_SECRET` to `backend/.env` yourself** | startup fails without secret; forged token → 401 |
| 2.2 | bcrypt teacher passwords + rehash on login | auth service | `backend/scripts/hash-teacher-passwords.js` | TD-02 | M002 (P3), so ordered after CH-3.2 or using a temporary column check | Lockout if migration is buggy; keep the plaintext fallback until verified | correct/incorrect pw, plaintext→hash upgrade, timing-safe |
| 2.3 | **Disable legacy endpoints by default** (`LEGACY_STUDENT_API=false`); when explicitly enabled: validate `session_id` (positive int, exists, open), add Deprecation/Sunset headers. Removal stages R1–R4 (existing-vs-proposed §6) | `legacy-student.routes.js`, `src/config.js` | `src/middleware/validate.js` | TD-03 path traversal, C4 | P1 | **The current `start_lab.sh` stops working** until the agent is ready or the flag is set. This is intentional | flag off → 404; flag on: `../x`, `1;`, `-1`, unknown id → 400/404; no file created outside `sessions/` |
| 2.4 | Central error handler, no `error.message` leakage, body size limit, login rate limit, security headers | `src/app.js` | `src/middleware/rate-limit.js` | S6–S8 | P1 | Rate limit too strict in a lab (many students behind one NAT IP); limit per login_id + IP | 429 after N failures; 500 body has no internals |

## 4. Phase 3 — Database migrations

| CH | Change | Existing affected | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|---|
| 3.1 | Migration runner + baseline; split seeds | `db/schema.sql` (kept; header comment only) | `backend/src/db/migrate.js`, `backend/migrations/000…008_*.sql`, `db/seeds/dev_seed.sql` | Versioned schema | CH-1.2 backup, schema diff of live DB | Baseline mismatch with the live DB | fresh DB: all migrations apply; re-run is a no-op; baseline-mark on the existing DB |
| 3.2 | M002–M008 (see `existing-vs-proposed-architecture.md` §5) | — | migration files | Auth, participations, events, attendance, indexes | 3.1 | Partial unique index fails on duplicate open sessions | constraint tests: duplicate open session rejected; `end_time <= start_time` rejected after VALIDATE |
| 3.3 | Data cleanup script (dry-run by default) | — | `backend/scripts/cleanup-open-sessions.js` | Close stale open `student_lab_sessions`, fix invalid intervals before VALIDATE | 3.1 | Modifies live data → dry-run report first, your approval, backup | dry-run produces no writes; apply mode idempotent |

## 5. Phase 4 — Agent API and server-side session logic

| CH | Change | Existing affected | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|---|
| 4.1 | Student credentials admin CLI | — | `backend/scripts/set-student-password.js` | D8 | M002 | Weak initial passwords; enforce min length | hash stored, never logged |
| 4.2 | `POST /api/agent/login` + participation/connection service (resume, supersede) | `src/middleware/auth.js` (roles) | `src/routes/agent.routes.js`, `src/services/participation.service.js`, `src/repositories/participation.repo.js` | D8, D9 | M004, M005 | Races on concurrent logins → transaction + unique index | no lab → 403; resume returns same participation; concurrent login → one open connection |
| 4.3 | `GET /api/agent/status` heartbeat | — | (same route file) | D10 | 4.2 | Load: 1 req/10 s/student (trivial) | state transitions active→ending→ended; revoked after supersede |
| 4.4 | `POST /api/agent/events` idempotent ingestion | — | `src/services/event-ingestion.service.js`, `src/validation/event-schema.js` | D7, D11 | M006 | Large payloads → limits; window enforcement too strict with clock skew → offset + 60 s tolerance | duplicate batch → all `duplicate`; out-of-window → rejected; student A cannot post to B |
| 4.5 | Expiry reaper with stale state + configurable reconnection grace period (C1) | `server.js` (start/stop timer) | `src/services/expiry.service.js` | D10, TD-12 | 4.2 | Reaper closing live connections due to bugs → stale state first, close only after `RECONNECT_GRACE_SECONDS`, logs | fake clock: heartbeat gap < stale → active; stale < gap < grace → stale then back to active on resume, same connection; gap > grace → closed, participation still open; lab end closes all + freezes attendance |
| 4.6 | Fix `end-lab` / `start-lab` semantics | `lab.routes.js`, lab service | — | B2–B5 | M003 | Dashboard expects current response fields → keep them | cancel scheduled keeps valid interval; only that lab's connections closed; overlap rejected |
| 4.7 | `active-sessions` from DB (compat shape) | monitoring service | — | TD-31, TD-34 | 4.4 | Legacy flat-file sessions: still read files for sessions without DB events | response shape snapshot test |

## 6. Phase 5 — Monitoring agent core (Node, no shell yet)

| CH | Change | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|
| 5.1 | Config, api-client, auth (masked prompt) | `agent/package.json`, `agent/bin/lab-agent.js`, `agent/src/{config,api-client,auth}.js` | Modules 1, 7 | P4 API | Masked input differs on Windows consoles → test on both | stub server: login ok/401/403/timeout |
| 5.2 | Event factory + durable queue + delivery | `agent/src/{event-factory,event-queue}.js` | Modules 5, 6 | 5.1 | Spool corruption on power loss → line-level JSON parse, skip + `monitor.gap` | crash-restart resend, backoff, compaction |
| 5.3 | Filesystem monitor | `agent/src/fs-monitor.js` | Module 4 | 5.2 | Large workspaces → caps | temp-dir scenarios (design doc §11) |
| 5.4 | Session monitor + lifecycle | `agent/src/{session-monitor,lifecycle}.js` | Modules 2, 8 | 5.1–5.3 | Wrong state handling kills the student's shell early → explicit states, grace period | stub-backend lifecycle scenarios |
| 5.5 | Redaction | `agent/src/redact.js` | Req. 7 | — | Over- or under-redaction | table-driven cases |

**Existing files affected in P5:** none.

## 7. Phase 6 — Shell adapters and launchers

| CH | Change | Existing affected | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|---|
| 6.1 | Bash hook + command-monitor | — | `agent/src/shell/bash-hook.sh`, `agent/src/command-monitor.js`, `agent/src/shell/index.js` | D3, D4 | P5 | Student `.bashrc` overriding `PROMPT_COMMAND` → hook appended after sourcing `.bashrc` | scripted bash session; special characters; exit codes |
| 6.2 | PowerShell hook | — | `agent/src/shell/powershell-hook.ps1` | D4 | 6.1 | Custom `prompt` from profile (oh-my-posh) → wrap original | scripted PS session on Windows (manual or Windows CI) |
| 6.3 | Linux / Git Bash / WSL launcher | `scripts/start_lab.sh` (becomes launcher), `scripts/config.sh` (robust `.env` parsing) | `scripts/legacy/start_lab_legacy.sh` (copy of current), `scripts/legacy/track_files.sh` (moved copy) | D2 | 6.1 | Students using the old flow → legacy script kept, legacy API flag on | launcher without Node → clear error; with Node → agent starts |
| 6.4 | Windows launcher | — | `scripts/start_lab.ps1`, `scripts/start_lab.cmd` | Windows support | 6.2 | Execution policy, Node not on PATH | manual checklist |

## 8. Phase 7 — Teacher-side features (frontend + read APIs)

| CH | Change | Existing affected | New files | Reason | Deps | Risks | Tests |
|---|---|---|---|---|---|---|---|
| 7.1 | Split `App.jsx` (visually identical) | `frontend/src/App.jsx` | `src/api/client.js`, `src/hooks/{useAuth,usePolling}.js`, `src/components/*`, `src/pages/{Login,Dashboard}.jsx` | Maintainability | — | Visual regressions → screenshot comparison before/after | Vitest: `parseFileLogs`, schedule defaults (fix UTC date bug) |
| 7.2 | Incremental event timeline in the student modal | modal component | `src/components/EventTimeline.jsx` | Replace full-log polling | CH-4.4 | Mixed legacy/new sessions → render both | cursor pagination test |
| 7.3 | Attendance view (present/late/partial/absent) | attendance panel | `backend/src/services/attendance.service.js`, `src/components/AttendanceTable.jsx` | Req. attendance | M007, 4.5 | Rule disagreements → configurable thresholds | service unit tests with crafted connection intervals (overlaps, reconnects, unclean ends) |
| 7.4 | History + student registry + working search | header search box | `backend/src/routes/{history,students}.routes.js`, `src/pages/{History,StudentHistory}.jsx` | README promises, TD-20 | 7.1 | Adding a router (`react-router-dom` dependency) vs simple tab state → **prefer tab state, no new dep** | API tests; search filter test |

## 9. Phase 8 — Two-laptop validation and documentation

- **Existing affected:** `README.md` (rewritten to match reality), `.env.example`
- **New:** `docs/operations/two-laptop-setup.md` (IP discovery, firewall rule, Private network profile, connectivity check, hotspot fallback), `docs/operations/limitations.md`, `docs/testing/manual-test-matrix.md`
- **Test matrix (manual, recorded results):**

| Scenario | Linux+Bash | Win+PowerShell | Git Bash | WSL |
|---|---|---|---|---|
| Login, wrong password, no active lab | ✓ | ✓ | ✓ | ✓ |
| Commands incl. quotes/unicode/multi-line appear once with exit code | ✓ | ✓ | ✓ | ✓ |
| `sudo`/`Read-Host` password not captured | ✓ | ✓ | ✓ | ✓ |
| File create/modify/delete/rename, editor save | ✓ | ✓ | ✓ | ✓ |
| Wi-Fi off 60 s then on: no loss, no duplicates | ✓ | ✓ | ✓ | ✓ |
| Kill agent, relaunch: same participation, no create storm | ✓ | ✓ | ✓ | ✓ |
| Teacher ends lab: shell terminated, attendance frozen | ✓ | ✓ | ✓ | ✓ |
| Lab expires naturally: connections closed server-side | ✓ | ✓ | ✓ | ✓ |
| Second agent for same student supersedes the first | ✓ | ✓ | — | — |

- Legacy endpoints are already off by default. After the matrix passes and with your approval, execute removal stages R3–R4.

## 10. Phase 9 — Optional hardening (only if time allows)

| Item | Reason | Risk |
|---|---|---|
| M009 `TIMESTAMPTZ` conversion of legacy columns | Timezone correctness | Data reinterpretation; backup required |
| M010 drop plaintext `teachers.password` | Remove secret | Irreversible |
| SSE or WebSocket push to dashboard | Lower latency | New moving part |
| HTTPS (self-signed) on LAN | Encrypt credentials in transit | Certificate trust on student laptops |
| Node SEA single-binary agent | No Node install needed | Build pipeline per OS |
| Incremental TypeScript adoption | Type safety | Build tooling |
| Retire `lab_sessions.is_active`, `/api/lab/start|stop`, `/api/time-adjustment` | Dead code | Out of current scope |

---

## 11. Cross-cutting risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Live DB differs from `schema.sql` | Medium | High | Schema diff before M000; backup |
| Campus Wi-Fi client isolation blocks LAN traffic | Medium | Demo-breaking | Pre-check; phone hotspot fallback |
| Windows firewall blocks port 3001 | High | Demo-breaking | Documented rule; health-check from the student laptop |
| Node missing on a student laptop | Medium | Blocking | Launcher check; install notes; SEA later |
| Scope creep (history/analytics) delays the core demo | Medium | Medium | P7 is off the critical path |
| Student tampering | Certain (possible) | Monitoring gaps | Documented limitation; heartbeat gaps visible to the teacher |

## 12. Outstanding approvals before implementation (Phase 3+)

1. Safe Git file list (§2), including the seed password in `db/schema.sql`. **No Git init/commit until approved (C7).**
2. Test DB `lab_tracker_test` + `supertest`. **Deferred (C6).**
3. Open decisions in `docs/requirements/09-open-decisions.md`.
