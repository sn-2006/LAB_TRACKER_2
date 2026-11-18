# Implementation Status & Recommendations

Legend: **VERIFIED** · **PARTIAL** · **DEFECTIVE** · **MISSING** · **UNVERIFIED** (see project-inventory.md).
"VERIFIED" here means verified by build/syntax execution or by unambiguous code + persisted evidence. The backend was not running and the DB was not queried, so no runtime API test was performed.

## Feature matrix

| # | Feature | Status | Evidence |
|---|---|---|---|
| 1 | Backend boots / syntax valid | VERIFIED (syntax) · UNVERIFIED (runtime) | `node --check backend/server.js` |
| 2 | Frontend builds | VERIFIED | `vite build`; matches `frontend/dist` |
| 3 | Teacher login (JWT) | DEFECTIVE | `POST /api/login` `server.js:39-71`: plaintext pw, hard-coded secret |
| 4 | Protected teacher routes | PARTIAL | `requireAuth` `server.js:20-33` correct, but secret is forgeable |
| 5 | Start lab immediately | PARTIAL | `/api/start-lab` `server.js:218-237`; `handleStartLab` `App.jsx:188` |
| 6 | Schedule future lab | PARTIAL | same; no overlap/past/duration validation; UTC date default bug |
| 7 | Countdown / elapsed timers | PARTIAL | `App.jsx:136-166`; TZ risk |
| 8 | Stop / cancel lab | DEFECTIVE | `/api/end-lab` `server.js:243-263` (global close, invalid interval) |
| 9 | Student join (start-session) | PARTIAL | `server.js:329-369`; works logically, no auth, race |
| 10 | Student leave (end-session) | PARTIAL | `server.js:375-385`, `start_lab.sh:68-78`; not sent on hard kill |
| 11 | Student authentication | MISSING | `whoami` only |
| 12 | Telnet-based access | MISSING | no files |
| 13 | `welcome.py` login shell | MISSING | no file |
| 14 | Command capture | DEFECTIVE | DEBUG trap `start_lab.sh:88-99`; quoted output in `sessions/6_commands.log`; bypassable |
| 15 | Command output capture | MISSING | `activity_logs.output` unused |
| 16 | File create/modify/delete tracking | DEFECTIVE (Linux/Windows) · UNVERIFIED (macOS) | `track_files.sh:52,74`; `file -I` fails on GNU |
| 17 | File content snapshot | PARTIAL | first 200 lines via `/api/log-file`; not in DB |
| 18 | Live dashboard of connected students | PARTIAL | `/api/active-sessions` + `App.jsx:483-519`; ghosts after expiry |
| 19 | Per-student terminal/file view | PARTIAL | modal `App.jsx:541-601` |
| 20 | Auto-terminate student on lab end | PARTIAL / UNVERIFIED | poller `start_lab.sh:102-114`; trap deferral |
| 21 | Attendance (present) | PARTIAL | `/api/attendance` `server.js:308-323` |
| 22 | Attendance (absent) | MISSING | README only |
| 23 | Persist events in DB | MISSING | flat files only; tables unused |
| 24 | Lab history / archive | MISSING | README endpoints absent |
| 25 | Student-wise history | MISSING | README endpoint absent |
| 26 | Student registry API/UI | MISSING | README `/api/students` absent |
| 27 | Search students | MISSING | input not wired `App.jsx:450` |
| 28 | Time adjustments (extensions) | DEFECTIVE | endpoint writes, nothing reads; no UI |
| 29 | Lab definition start/stop (`/api/lab/*`) | DEFECTIVE (dead) | flag never read |
| 30 | Multi-lab / multi-teacher | MISSING | `lab_id = 1` hard-coded |
| 31 | Health check | VERIFIED (code) | `/api/health` |
| 32 | DB schema | PARTIAL | `db/schema.sql`; weak constraints |
| 33 | Migrations | MISSING | — |
| 34 | Automated tests | MISSING | — |
| 35 | Real-time push (WS/SSE) | MISSING | 5 s polling |

---

## 1. What currently works

- Backend code is syntactically valid; frontend compiles and the committed build is current.
- The **core happy path is logically coherent** (by code reading): a teacher logs in, starts or schedules a lab, a student on **macOS** runs `start_lab.sh`, a session row is created, commands are posted and appended to a log, and the dashboard polls and shows the student with the command/file logs.
- Command logging reaches the backend. Session 6 evidence shows commands were recorded, although with stray quotes.
- JWT middleware logic, parameterised queries (except one safe interpolation), duplicate-session rejection, and the time-window logic for `current-lab` / `next-lab`.

## 2. What does not work

- File tracking on any non-macOS student machine (verified on this machine).
- Clean command logging (quotes, no timestamps, no output).
- Security: forgeable JWTs, plaintext passwords, unauthenticated student endpoints, path traversal, student impersonation.
- Ending a lab correctly (global close, invalid interval for cancelled schedules).
- Closing student sessions when a lab expires naturally; re-joining after a crash.
- Search box; time adjustments; `/api/lab/start|stop`.
- Everything in the README's "history", "absent", "students" and extra-tables sections.

## 3. What is partially implemented

Scheduling, timers, attendance (present only), student join/leave, dashboard monitoring, file content snapshots, automatic termination, the DB schema (tables for activity and snapshots exist but are unused).

## 4. What should be retained

- **The overall architecture:** central Express API + PostgreSQL, React/Vite dashboard, students talking only to the API (no DB credentials on student machines). This is sound.
- PostgreSQL and the core entities `teachers`, `students`, the session concepts, and the `activity_logs` / `file_snapshots` tables (good intent, needs wiring).
- The REST endpoint *contracts* used by the scripts (`start-session`, `end-session`, `log-command`, `log-file`, `current-lab`), so the existing scripts keep working during migration.
- The dashboard's UX flow and visual theme (`index.css`), login screen and student modal concept.
- `parseFileLogs` logic as a reference for the event model.
- `.env.example` approach.

## 5. What should be refactored

- `backend/server.js` → layered modules: `config`, `db` (pool), `routes`, `controllers`, `services` (LabSessionService, StudentSessionService, MonitoringService, AttendanceService, AuthService), `repositories`, `middleware` (auth, validation, error handler). Export `app` separately from `listen` for testability. Optionally migrate to TypeScript incrementally (the brief mentions TypeScript).
- `App.jsx` → `pages/` (Login, Dashboard, History), `components/` (Header, StatsGrid, StudentCard, StudentModal, AttendancePanel, ScheduleForm), `hooks/` (`usePolling`, `useAuth`), `api/` client module, plus a router.
- Schema → migrations with `TIMESTAMPTZ`, `NOT NULL`, `CHECK (end_time > start_time)`, partial unique index for one open session per student, FK indexes, and `student_lab_sessions` linked to the session **occurrence**.
- Monitoring persistence → write events to `activity_logs` / `file_snapshots` (or a unified `monitoring_events` table) instead of flat files; serve incremental deltas (`?since=`) instead of whole files.
- `track_files.sh` → portable (`md5sum`/`shasum` fallback, `file --mime-type`), configurable lifetime, retry instead of exit, `grep -F`.
- `start_lab.sh` command hook → fix quoting, add timestamp/cwd, and avoid the `python3` dependency.

## 6. What should be added

- Real password hashing (bcrypt, already a dependency) and a mandatory `JWT_SECRET` (fail fast if missing).
- Student authentication: per-session token returned by `start-session` and required on `log-*`/`end-session`; ideally a credential or one-time lab code instead of trusting `whoami`.
- Validation of `session_id` (integer, exists, open, owned by caller) to close the path-traversal hole.
- Automatic closing of student sessions at lab expiry (query-time or scheduled job).
- Attendance with absentees; lab/student history endpoints and UI; student registry management; working search.
- Migration tooling, seed scripts separate from DDL, and an automated test suite (backend: Jest/Vitest + Supertest against a test DB; frontend: Vitest; shell: Bats).
- Centralised error handling, structured logging, rate limiting, CORS allow-list, helmet.
- Git repository initialisation before any change.
- ~~Telnet + `welcome.py` server-side shell~~. **Superseded by ADR-001:** Telnet and `welcome.py` are out of scope. A student-side Monitoring Agent is used instead (see `final-architecture-decision.md`). The agent is not tamper-proof, and this is documented.

## 7. What should be replaced (with justification)

| Replace | With | Justification |
|---|---|---|
| Flat-file logs in `sessions/` | DB tables (`activity_logs`, `file_snapshots` / events table) | Integrity, history, querying, backups; tables already exist; eliminates path-traversal surface and the duplicate-writer issue |
| Text marker protocol (`----- CONTENT START -----`) | Structured JSON events (`{type, path, hash, content, ts}`) | Removes fragile parsing and interleaving bugs |
| Full-log 5 s polling | Incremental fetch, then SSE/WebSocket | Linear growth in payload and blocking I/O today |
| Client-side DEBUG-trap → `curl` monitoring | Student Monitoring Agent: prompt hooks → local spool → durable queue → idempotent HTTP ingestion (ADR-001, D2–D7) | Fixes quoting/loss/termination defects. Still client-side, so not tamper-proof (documented limitation; server-side shell options rejected) |
| macOS-only `file -I` / `md5` | Portable equivalents | Currently broken on Linux/Windows |
| Dead endpoints `/api/lab/start`, `/api/lab/stop` | Remove or fold into a real lab-definition CRUD | They change a flag nothing reads |
| `frontend/fix.py`, `test_track.sh`, duplicate `test_validation2.sh`, empty `a.c`/`dummy.txt` | Archive (not delete) after approval | Obsolete or destructive (`test_track.sh` runs `rm -f lab_users/<student-b>/*`) |

## 8. Risks of modifying the existing project

1. **No version control.** No git, so any edit is irreversible without manual backups. *Mitigation: `git init` and an initial commit (with `.env` ignored, which `.gitignore` already does) before Phase 1.*
2. **Live DB drift.** The live `lab_tracker` DB may not match `schema.sql`. Migrations written against `schema.sql` could fail or lose data. *Mitigation: dump the live schema (`pg_dump --schema-only`) and diff before writing migrations.*
3. **Script/API contract coupling.** Student machines run copies of `start_lab.sh` that call specific endpoints and payload shapes. Changing them breaks deployed clients. *Mitigation: version the API or keep the old contracts during the transition.*
4. **Hidden text-format coupling.** The backend, tracker and React parser share the log-file text format. Changing one silently breaks the others.
5. **Timezone change.** Moving `TIMESTAMP` → `TIMESTAMPTZ` reinterprets existing rows; it needs an explicit `AT TIME ZONE` conversion.
6. **Auth hardening invalidates sessions.** Setting a real `JWT_SECRET` logs everyone out; hashing passwords requires a one-time migration of existing teacher rows.
7. **Platform variance.** Students may use macOS, Linux or Git Bash; each script change must be tested on all three.
8. **Runtime data in the source tree.** `lab_users/` and `sessions/` contain real student work and logs. Careless restructuring could destroy evidence or student files.
9. ~~Scope ambiguity (Telnet / `welcome.py`)~~. **Resolved by ADR-001:** not implemented. The direction is a modular student agent.

> **Update 2026-11-18:** Final architecture approved. See `final-architecture-decision.md`, `existing-vs-proposed-architecture.md`, `monitoring-agent-design.md` and `revised-implementation-roadmap.md`. Phase 0 findings above remain valid as the baseline.

---

*Phase 0 complete. No application code, configuration, dependencies or database were changed. Awaiting approval before any implementation.*
