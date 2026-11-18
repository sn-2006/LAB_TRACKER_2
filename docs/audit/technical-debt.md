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
