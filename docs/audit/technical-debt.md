# Technical Debt Register

Severity: **C** critical · **H** high · **M** medium · **L** low.
IDs reference the detailed audit files (S = backend security, B = backend logic).

## Security

| ID | Sev | Debt | Location |
|---|---|---|---|
| TD-01 | C | Hard-coded JWT secret fallback is in effect (`JWT_SECRET` not configured) | `backend/server.js:17` |
| TD-02 | C | Teacher passwords stored and compared in plaintext; bcryptjs unused | `server.js:57`, `db/schema.sql:70` |
| TD-03 | H | Path traversal / arbitrary `.log` file append via `session_id` | `server.js:396`, `server.js:413` |
| TD-04 | H | No student authentication; identity is `whoami` | `scripts/start_lab.sh:18`, `server.js:329` |
| TD-05 | H | Student endpoints unauthenticated and session ownership unchecked | `server.js:329-419` |
| TD-06 | M | Open CORS, no rate limiting, no helmet, error details leaked | `server.js:11` et al. |
| TD-07 | M | Command monitoring trivially bypassable (client-side DEBUG trap) | `start_lab.sh:88-99` |
| TD-08 | L | JWT in localStorage | `frontend/src/App.jsx:54` |

## Correctness

| ID | Sev | Debt | Location |
|---|---|---|---|
| TD-10 | H | File tracker non-functional outside macOS (`file -I`, `md5`) | `scripts/track_files.sh:52,74` |
| TD-11 | H | Commands stored with literal quotes | `start_lab.sh:95` → `sessions/6_commands.log` |
| TD-12 | H | Student sessions not closed when lab expires, so the dashboard shows ghosts and re-joins get 409 | `server.js:115-127,347-351` |
| TD-13 | H | `end-lab` closes all student sessions globally; corrupts scheduled rows (`end_time < start_time`) | `server.js:246-257` |
| TD-14 | M | Session termination likely doesn't close the student shell (trap deferred while child runs) | `start_lab.sh:102-116` |
| TD-15 | M | Duplicate event lines when tracker stdout and backend write the same log file | `start_lab.sh:61`, `server.js:413` |
| TD-16 | M | Attendance computed by time overlap with latest row; no link to occurrence; no absentees | `server.js:308-323` |
| TD-17 | M | Tracker hard-coded 1 h lifetime; dies on one failed health check | `track_files.sh:43-47,102-110` |
| TD-18 | M | `TIMESTAMP` without TZ mixed with `TIMESTAMPTZ` inserts | `db/schema.sql` |
| TD-19 | M | Schedule form default date in UTC, time in local | `App.jsx:31-36` |
| TD-20 | L | Search box non-functional | `App.jsx:450-454` |
| TD-21 | L | `parseFileLogs` keys by basename, merging different files | `App.jsx:269` |
| TD-22 | L | Non-atomic duplicate-session check | `server.js:348-358` |

## Architecture & design

| ID | Sev | Debt |
|---|---|---|
| TD-30 | H | Monolithic `server.js` (routes + logic + SQL + file I/O) |
| TD-31 | H | Monitoring data in flat files rather than the DB; unused `activity_logs`/`file_snapshots` tables |
| TD-32 | H | Data model: `student_lab_sessions.lab_id` points at lab definition, not occurrence; `lab_id = 1` hard-coded |
| TD-33 | M | Monolithic `App.jsx`; no routing, components, hooks or API layer |
| TD-34 | M | Polling with full-log transfer every 5 s; synchronous FS reads on the request path |
| TD-35 | M | Text-marker protocol (`----- CONTENT START -----`) shared between Bash and React |
| TD-36 | M | Dead features: `/api/lab/start`, `/api/lab/stop`, `/api/time-adjustment`, `/api/me`, `lab_sessions.is_active` |
| TD-37 | L | `pool.on('error')` exits the process; no graceful shutdown |
| TD-38 | L | `PGDATABASE` ignored (hard-coded DB name) |

## Process & hygiene

| ID | Sev | Debt |
|---|---|---|
| TD-40 | H | Not a git repository, so changes cannot be rolled back |
| TD-41 | H | No automated tests; no test script in package.json |
| TD-42 | M | No migrations; seeds mixed with DDL; non-idempotent |
| TD-43 | M | README describes non-existent tables, endpoints and features |
| TD-44 | L | Stray/obsolete files: `a.c`, `dummy.txt`, `frontend/fix.py`, `test_validation2.sh` (duplicate), `test_track.sh` (destructive, obsolete), `scripts/sessions/` artefact, root `package-lock.json` with no `package.json` |
| TD-45 | L | Runtime data (`lab_users/`, `sessions/`) lives inside the source tree; generated `.bash_init` files with LAN URLs left behind |
| TD-46 | L | No TypeScript, ESLint or Prettier; plain JS in both tiers |
| TD-47 | L | `config.sh` `.env` loader breaks on values with spaces |
| TD-48 | H | *(found in Phase 3 preparation)* Every shell script has CRLF line endings (`scripts/*.sh`, `test_*.sh`). Git Bash tolerates this (verified). Standard Linux Bash fails on a `#!/bin/bash\r` shebang and `\r` in commands (expected behaviour, not verified on Linux). Fix: `.gitattributes` `*.sh text eol=lf` and renormalise |

## Phase 4–7 status (2026-11-22)

Code status after Phases 4–7 (Phase 6: `docs/implementation/phase-6-student-auth.md`; Phase 7: `docs/implementation/phase-7-agent.md`). "Live pending" = the code and tools are done, but the live database still needs the approved rollout steps in `docs/operations/migration-runbook.md`.

| ID | Status | How (step) |
|---|---|---|
| TD-01 | **Resolved** | No fallback secret; startup validation (P4-1); HS256 pinned, `iss`/`aud`/`role` checked (P4-7) |
| TD-02 | **Resolved in code; live pending (L5, L7)** | bcrypt only, no plaintext comparison anywhere (P4-6); hashing tool; migrations 0002/0003 |
| TD-03 | **Resolved** | Session IDs strictly validated; log paths confined to `sessions/` (P4-4) |
| TD-04 | **Resolved** | Student authentication with bcrypt (`POST /api/agent/login`), timing-safe burns, student JWT with claims `role: 'student'`, `sub`, `participation_id`, `connection_id`, `lab_session_id` (Phase 6) |
| TD-05 | **Resolved for modern API** | Modern Agent endpoints require student authentication with connection-bound validation (`createRequireStudentAuth` -> 401 `REVOKED` if closed or superseded). Legacy endpoints remain disabled by default (Phase 6) |
| TD-06 | **Resolved** | CORS allow-list, security headers, error envelope without internals (P4-2), login rate limit (P4-8) |
| TD-08 | Open | Frontend unchanged in Phase 4/5/6 (token still in `localStorage`) |
| TD-12 | **Resolved for agent connections** | Reconnection reuses the participation; previous connections superseded atomically; connections silent beyond `RECONNECT_GRACE_SECONDS` are closed (`HEARTBEAT_TIMEOUT`) by the heartbeat itself and by the `ExpiryService` timer; labs that end naturally have their connections and participations closed (`LAB_ENDED`). Legacy flat-file sessions are not expired (they never send heartbeats) |
| TD-22 | **Resolved** | Partial unique index `student_lab_sessions_one_open_per_student` and atomic transaction in `ParticipationRepository` prevent duplicate open sessions (Phase 5/6) |
| TD-31 | **Resolved for agent events** | Monitoring events are stored in PostgreSQL (`activity_logs`, `file_snapshots`) through `POST /api/agent/events` with UUID deduplication (Phase 7). Legacy flat files in `sessions/` remain for the legacy flow (OD-15) |
| TD-07 | **Mitigated, documented** | The agent hook is still client-side (not tamper-proof, design §5.4); limitations are stated in `agent/README.md` (FR-CM-08); gaps and lost connections are visible to the teacher |
| TD-10, TD-17 | **Resolved by the agent** | Node file monitor works on Windows, Linux, Git Bash and WSL (no `file -I`/`md5`), runs for the whole lab and survives network loss. The legacy `track_files.sh` is unchanged |
| TD-11 | **Resolved by the agent** | Commands are transported base64/JSON and stored exactly as typed (tests with quotes, `# Technical Debt Register

Severity: **C** critical · **H** high · **M** medium · **L** low.
IDs reference the detailed audit files (S = backend security, B = backend logic).

## Security

| ID | Sev | Debt | Location |
|---|---|---|---|
| TD-01 | C | Hard-coded JWT secret fallback is in effect (`JWT_SECRET` not configured) | `backend/server.js:17` |
| TD-02 | C | Teacher passwords stored and compared in plaintext; bcryptjs unused | `server.js:57`, `db/schema.sql:70` |
| TD-03 | H | Path traversal / arbitrary `.log` file append via `session_id` | `server.js:396`, `server.js:413` |
| TD-04 | H | No student authentication; identity is `whoami` | `scripts/start_lab.sh:18`, `server.js:329` |
| TD-05 | H | Student endpoints unauthenticated and session ownership unchecked | `server.js:329-419` |
| TD-06 | M | Open CORS, no rate limiting, no helmet, error details leaked | `server.js:11` et al. |
| TD-07 | M | Command monitoring trivially bypassable (client-side DEBUG trap) | `start_lab.sh:88-99` |
| TD-08 | L | JWT in localStorage | `frontend/src/App.jsx:54` |

## Correctness

| ID | Sev | Debt | Location |
|---|---|---|---|
| TD-10 | H | File tracker non-functional outside macOS (`file -I`, `md5`) | `scripts/track_files.sh:52,74` |
| TD-11 | H | Commands stored with literal quotes | `start_lab.sh:95` → `sessions/6_commands.log` |
| TD-12 | H | Student sessions not closed when lab expires, so the dashboard shows ghosts and re-joins get 409 | `server.js:115-127,347-351` |
| TD-13 | H | `end-lab` closes all student sessions globally; corrupts scheduled rows (`end_time < start_time`) | `server.js:246-257` |
| TD-14 | M | Session termination likely doesn't close the student shell (trap deferred while child runs) | `start_lab.sh:102-116` |
| TD-15 | M | Duplicate event lines when tracker stdout and backend write the same log file | `start_lab.sh:61`, `server.js:413` |
| TD-16 | M | Attendance computed by time overlap with latest row; no link to occurrence; no absentees | `server.js:308-323` |
| TD-17 | M | Tracker hard-coded 1 h lifetime; dies on one failed health check | `track_files.sh:43-47,102-110` |
| TD-18 | M | `TIMESTAMP` without TZ mixed with `TIMESTAMPTZ` inserts | `db/schema.sql` |
| TD-19 | M | Schedule form default date in UTC, time in local | `App.jsx:31-36` |
| TD-20 | L | Search box non-functional | `App.jsx:450-454` |
| TD-21 | L | `parseFileLogs` keys by basename, merging different files | `App.jsx:269` |
| TD-22 | L | Non-atomic duplicate-session check | `server.js:348-358` |

## Architecture & design

| ID | Sev | Debt |
|---|---|---|
| TD-30 | H | Monolithic `server.js` (routes + logic + SQL + file I/O) |
| TD-31 | H | Monitoring data in flat files rather than the DB; unused `activity_logs`/`file_snapshots` tables |
| TD-32 | H | Data model: `student_lab_sessions.lab_id` points at lab definition, not occurrence; `lab_id = 1` hard-coded |
| TD-33 | M | Monolithic `App.jsx`; no routing, components, hooks or API layer |
| TD-34 | M | Polling with full-log transfer every 5 s; synchronous FS reads on the request path |
| TD-35 | M | Text-marker protocol (`----- CONTENT START -----`) shared between Bash and React |
| TD-36 | M | Dead features: `/api/lab/start`, `/api/lab/stop`, `/api/time-adjustment`, `/api/me`, `lab_sessions.is_active` |
| TD-37 | L | `pool.on('error')` exits the process; no graceful shutdown |
| TD-38 | L | `PGDATABASE` ignored (hard-coded DB name) |

## Process & hygiene

| ID | Sev | Debt |
|---|---|---|
| TD-40 | H | Not a git repository, so changes cannot be rolled back |
| TD-41 | H | No automated tests; no test script in package.json |
| TD-42 | M | No migrations; seeds mixed with DDL; non-idempotent |
| TD-43 | M | README describes non-existent tables, endpoints and features |
| TD-44 | L | Stray/obsolete files: `a.c`, `dummy.txt`, `frontend/fix.py`, `test_validation2.sh` (duplicate), `test_track.sh` (destructive, obsolete), `scripts/sessions/` artefact, root `package-lock.json` with no `package.json` |
| TD-45 | L | Runtime data (`lab_users/`, `sessions/`) lives inside the source tree; generated `.bash_init` files with LAN URLs left behind |
| TD-46 | L | No TypeScript, ESLint or Prettier; plain JS in both tiers |
| TD-47 | L | `config.sh` `.env` loader breaks on values with spaces |
| TD-48 | H | *(found in Phase 3 preparation)* Every shell script has CRLF line endings (`scripts/*.sh`, `test_*.sh`). Git Bash tolerates this (verified). Standard Linux Bash fails on a `#!/bin/bash\r` shebang and `\r` in commands (expected behaviour, not verified on Linux). Fix: `.gitattributes` `*.sh text eol=lf` and renormalise |

## Phase 4–7 status (2026-11-22)

Code status after Phases 4–7 (Phase 6: `docs/implementation/phase-6-student-auth.md`; Phase 7: `docs/implementation/phase-7-agent.md`). "Live pending" = the code and tools are done, but the live database still needs the approved rollout steps in `docs/operations/migration-runbook.md`.

| ID | Status | How (step) |
|---|---|---|
| TD-01 | **Resolved** | No fallback secret; startup validation (P4-1); HS256 pinned, `iss`/`aud`/`role` checked (P4-7) |
| TD-02 | **Resolved in code; live pending (L5, L7)** | bcrypt only, no plaintext comparison anywhere (P4-6); hashing tool; migrations 0002/0003 |
| TD-03 | **Resolved** | Session IDs strictly validated; log paths confined to `sessions/` (P4-4) |
| TD-04 | **Resolved** | Student authentication with bcrypt (`POST /api/agent/login`), timing-safe burns, student JWT with claims `role: 'student'`, `sub`, `participation_id`, `connection_id`, `lab_session_id` (Phase 6) |
| TD-05 | **Resolved for modern API** | Modern Agent endpoints require student authentication with connection-bound validation (`createRequireStudentAuth` -> 401 `REVOKED` if closed or superseded). Legacy endpoints remain disabled by default (Phase 6) |
| TD-06 | **Resolved** | CORS allow-list, security headers, error envelope without internals (P4-2), login rate limit (P4-8) |
| TD-08 | Open | Frontend unchanged in Phase 4/5/6 (token still in `localStorage`) |
| TD-12 | **Resolved for agent connections** | Reconnection reuses the participation; previous connections superseded atomically; connections silent beyond `RECONNECT_GRACE_SECONDS` are closed (`HEARTBEAT_TIMEOUT`) by the heartbeat itself and by the `ExpiryService` timer; labs that end naturally have their connections and participations closed (`LAB_ENDED`). Legacy flat-file sessions are not expired (they never send heartbeats) |
| TD-22 | **Resolved** | Partial unique index `student_lab_sessions_one_open_per_student` and atomic transaction in `ParticipationRepository` prevent duplicate open sessions (Phase 5/6) |
, Unicode) |
| TD-14 | **Resolved by the agent** | At lab end or revocation the agent terminates the shell tree after a grace period (`taskkill /T /F`, SIGHUP→SIGKILL) |
| TD-15 | **Resolved by the agent** | Events have UUIDs; the server stores each once (`ON CONFLICT (event_id) DO NOTHING`) |
| TD-32 | **Resolved** | `lab_participations` links student to lab occurrence; `student_lab_sessions.participation_id` links connection to participation; handled by `ParticipationRepository` & `ParticipationService` (Phase 5/6) |
| TD-37 | **Resolved** | Pool errors logged, no exit; graceful shutdown (P4-1) |
| TD-38 | **Resolved** | `PGDATABASE` honoured (P4-1) |
| TD-41 | Improved | Backend 350 tests (`npm test`) + 70 PostgreSQL tests (`npm run test:db`, incl. agent↔backend end-to-end); agent 43 tests (`agent: npm test`) |
| TD-42 | **Resolved in code; live pending (L3, L4)** | Migration runner, baseline equal to live schema (P4-5); migrations 0000–0009 complete |
| S7, S9 | **Resolved** | Central error handler (P4-2); parameterised start-lab SQL + static check (P4-3) |
| TD-49 | **Resolved** | Both golden master candidates (`default` and `legacy-enabled`) reviewed, approved and promoted in commit `dc59318` |
| TD-50 | Open, low | Rate-limit state is in memory: reset on restart, not shared between processes (single-process deployment). Since Phase 6 teacher and agent logins have separate limiters |
| TD-51 | Open, medium (needs golden approval) | Teacher `POST /api/end-lab` still uses the legacy path (`closeAllOpen`): agent connections it closes get no close reason (FR-PC-10/13 expect `TEACHER_ENDED`) and the occurrence's `ended_at` is not set. The expiry run then closes the participations (`LAB_ENDED`). Fixing it changes the SQL recorded in the approved golden master (`end-lab` cases) → planned with the end-lab semantics fix (roadmap CH-4.6, audit B5) |
| TD-52 | Open, low (needs golden approval) | `GET /api/active-sessions` keeps its golden-frozen legacy shape; the agent view with `connection_state` is the separate `GET /api/active-participants`. Merge them (API spec §7.1) when the dashboard is updated |
| TD-53 | Open, low | `backend/test/db/migrations.test.js` (Phase 5) has 450 lines, above the 400-line rule (static check S4). Split when next touched |
| TD-54 | Open, low | The domain classes `Participation`/`Connection` (Phase 3) are not used by `ParticipationService`, which works on repository rows; the state rules are implemented in SQL and the service. Align or retire in the attendance phase |
| TD-55 | Open, medium | Teacher view of the stored agent events (timeline per participation, redacted/gap markers, FR-TM-03..06) is not implemented; events are only in the database |
| TD-56 | Open, medium | No launcher yet: students start the agent with `node agent/bin/lab-agent.js`; `scripts/start_lab.sh` still runs the legacy flow (roadmap CH-6.3/6.4) |
| TD-57 | Open, low | Agent tested on Windows (PowerShell 5.1, Bash 5.3); Linux/WSL and an interactive PowerShell console are covered only by the manual validation matrix |
