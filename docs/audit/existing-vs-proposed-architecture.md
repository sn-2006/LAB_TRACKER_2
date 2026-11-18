# Existing vs Proposed Architecture

Companion to `final-architecture-decision.md` (decisions D1–D13) and `monitoring-agent-design.md`.

## 1. Side-by-side comparison

| Concern | Existing (Phase 0 evidence) | Proposed |
|---|---|---|
| Student client | `start_lab.sh` wrapper + `track_files.sh` + generated `.bash_init` (Bash/macOS only) | Launcher (`start_lab.sh` / `start_lab.ps1`) → **Node agent** that owns the shell |
| Student identity | `whoami`, unauthenticated | Login ID + password → student JWT bound to a connection |
| Command capture | `DEBUG` trap → `curl` per simple command; literal quotes; no time/cwd/exit | Prompt hook → local spool → agent; one record per command line with time, cwd, exit code; redaction |
| File capture | 10 s scan, `file -I` + `md5` (**broken off macOS**), first 200 lines, 4 HTTP calls per event | 5 s hash scan + `fs.watch` trigger; portable; ≤ 256 KB content; one structured event |
| Transport | Fire-and-forget `curl`, failures silent | Durable spool, batched POST, retry with backoff, idempotent `event_id` |
| Session status | Poller hits global `/api/current-lab`; `SIGHUP` can't close the shell | Per-connection heartbeat; agent kills its child shell; server reaper |
| Expiry | None server-side; tracker self-exits after 1 h | Server reaper: missed heartbeats → connection *stale* → closed only after the configurable grace period; participation stays open until lab end; lab end → all closed, attendance frozen |
| Reconnection | `409 Session already active` lockout | Resume the participation; new connection row; old one superseded |
| Persistence | Flat files `sessions/<id>.log`, `<id>_commands.log` | `activity_logs`, `file_snapshots` (existing tables, extended) |
| Attendance | Overlap with the latest lab row; present only | Participation + connection time; present/late/partial/absent; frozen at lab end |
| Teacher auth | Plaintext password, hard-coded JWT secret | bcrypt, mandatory `JWT_SECRET`, login rate limit |
| Backend structure | One 435-line `server.js` | `server.js` (entry) + `src/{routes,services,repositories,middleware,db}` |
| Frontend | One 604-line `App.jsx`, full-log polling | Same look; split into components/hooks/api; incremental event polling; attendance and history views |
| DB evolution | `schema.sql` only | Numbered SQL migrations + runner; `schema.sql` kept as baseline |
| Tests | None | `node:test` + `supertest` (backend), `node:test` (agent), Vitest (frontend, pure logic) |
| Realtime | 5 s polling | 5 s polling kept (incremental). WS/SSE optional later |

## 2. Data flow — proposed

```
student types command ─▶ shell prompt hook ─▶ ~/.lab-agent/<p>/cmd-spool ─▶ command-monitor ─┐
workspace file change ─▶ fs.watch trigger ─▶ scan + diff ─────────────────▶ fs-monitor ──────┤
                                                                                             ▼
                                                       event-factory (event_id, seq, time) ─▶ queue.jsonl (disk)
                                                                                             │ batch, retry
                                                                    POST /api/agent/events ◀─┘
                                                                            │ JWT → connection, participation
                                                                            ▼
                                                 activity_logs / file_snapshots (ON CONFLICT DO NOTHING)
                                                                            │
                              teacher dashboard ◀─ GET /api/participations/:id/events?after=<cursor>
```

## 3. Reuse / refactor / new — module inventory

### 3.1 Reused as-is (no functional change)

| Existing | Why it stays |
|---|---|
| PostgreSQL DB `lab_tracker` and tables `students`, `teachers`, `lab_sessions`, `active_lab_sessions` | Core entities are sound. Only additive migrations |
| `activity_logs`, `file_snapshots` tables | Become the event store (extended, not replaced) |
| `requireAuth` logic (`server.js:20-33`) | Correct; moved to `middleware/auth.js`, gains role checking |
| Endpoints `POST /api/login`, `GET /api/me`, `GET /api/health`, `GET /api/current-lab`, `GET /api/next-lab`, `POST /api/start-lab` | Contracts kept. Internals hardened |
| Frontend visual design (`index.css`), login screen, dashboard layout, student modal concept | Approved UX |
| `scripts/config.sh` + root `.env` `LAB_BACKEND_URL` | Agent reads the same variable |
| `lab_users/<login_id>/` workspace convention | Default agent workspace |
| `frontend/.env` `VITE_BACKEND_URL` | Unchanged |

### 3.2 Needs refactoring

| Existing | Refactor | Reason |
|---|---|---|
| `backend/server.js` | Becomes a thin entry (`require('./src/app')` + `listen` + reaper start). Handlers move to `src/routes/*`, logic to `src/services/*`, SQL to `src/repositories/*` | Testability (`app` exportable), separation of concerns |
| `POST /api/login` | bcrypt compare; transitional fallback for unmigrated plaintext rows that re-hashes on success | Security without breaking existing teachers |
| `POST /api/end-lab` | Act on one occurrence; cancel a scheduled row without rewriting `end_time`; close that lab's connections only; freeze attendance | Defects B5 / TD-13 |
| `POST /api/start-lab` | Validate duration and start; reject overlaps; record `created_by` teacher | B2–B4 |
| `GET /api/active-sessions` | Read from DB (participations + latest events) instead of flat files. Keep response fields for compatibility; add structured fields | Removes sync file I/O, ghosts |
| `GET /api/attendance` | Delegate to AttendanceService; add absent/late/partial; keep the existing present-list shape as a default | B7 |
| Legacy student endpoints `start-session`, `end-session`, `log-command`, `log-file` | **Disabled by default** (`LEGACY_STUDENT_API=false`, C4). They can be enabled explicitly only for transition testing, and are then validated (integer `session_id`, existence/open check). Staged removal (§6) | Security; controlled migration |
| `db/schema.sql` | Frozen as baseline `000`; seeds moved to `db/seeds/dev_seed.sql` (idempotent, no plaintext real secrets) | Migrations |
| `frontend/src/App.jsx` | Split into `pages/`, `components/`, `hooks/usePolling`, `hooks/useAuth`, `api/client.js`; `parseFileLogs` kept for legacy flat-file sessions and exported for tests | Maintainability |
| `scripts/start_lab.sh` | Becomes a launcher: checks Node, resolves backend URL, runs `node agent/bin/lab-agent.js --shell bash`. Current script preserved as `scripts/legacy/start_lab_legacy.sh` | D2 |
| `scripts/track_files.sh` | Retired from the active path; moved to `scripts/legacy/` | Replaced by fs-monitor |

### 3.3 New modules

| New | Purpose |
|---|---|
| `agent/**` | Student Monitoring Agent (see design doc §1) |
| `scripts/start_lab.ps1`, `scripts/start_lab.cmd` | Windows launchers |
| `backend/src/config.js` | Env loading and validation (fail fast without `JWT_SECRET`) |
| `backend/src/db/pool.js`, `backend/src/db/migrate.js`, `backend/migrations/*.sql` | Pool honouring `PGDATABASE`; dependency-free migration runner |
| `backend/src/middleware/{auth,error-handler,validate,rate-limit}.js` | Cross-cutting concerns |
| `backend/src/routes/agent.routes.js` | Agent API |
| `backend/src/services/{participation,event-ingestion,attendance,expiry}.service.js` | New business logic |
| `backend/src/routes/{history,students}.routes.js` | README-promised history and student registry (read-only) |
| `backend/scripts/set-student-password.js`, `backend/scripts/hash-teacher-passwords.js` | Admin CLIs |
| `backend/test/**`, `agent/test/**`, `frontend/src/**/*.test.js` | Tests |
| `docs/operations/two-laptop-setup.md`, `docs/operations/limitations.md` | Demo runbook and honest limitations |

## 4. `start_lab.sh` → agent mapping

| `start_lab.sh` (lines) | Current behaviour | New home | Change |
|---|---|---|---|
| 10-12 `source config.sh` | Load `LAB_BACKEND_URL` | Launcher (unchanged) + `agent/src/config.js` | Kept; agent also accepts `--server` |
| 15 `mkdir sessions` | Local log dir | — | Removed; agent uses its own data dir |
| 18 `LOGIN_ID=$(whoami)` | Identity | `auth.js` | `whoami` becomes only the *default* login-ID suggestion; password required |
| 28-50 `curl /api/start-session` + parse | Join | `auth.js` → `POST /api/agent/login` | Structured JSON; resume instead of 409 |
| 53-54 `lab_users/$LOGIN_ID` | Workspace | `config.js` / `fs-monitor.js` | Same default path; scope guard |
| 57-58 log file paths | Flat file names | — | Removed (DB persistence) |
| 61-62 launch `track_files.sh` | File tracking | `fs-monitor.js` | Portable rewrite |
| 68-78 `cleanup` trap → `/api/end-session`, kill PIDs | Teardown | `lifecycle.js` STOPPING | Flush queue, logout, kill shell tree |
| 81 `cd $USER_DIR` | Start in workspace | `shell/index.js` (`cwd` of child) | Same |
| 83 `touch $COMMAND_LOG` | — | — | Removed |
| 86-99 generate `.bash_init` with DEBUG trap + curl + python3 | Command capture | `shell/bash-hook.sh` (static file) + `command-monitor.js` | Static hook, local spool, no network in hook; no generated files left in the workspace |
| 102-114 poller on `/api/current-lab` | Session-end detection | `session-monitor.js` | Per-connection heartbeat, ending warning |
| 116 `bash --rcfile` | Interactive shell | `shell/index.js` spawn (child of agent) | Agent can terminate it |

## 5. Database changes (all additive first; destructive steps deferred)

> **Note (Phase 2):** the M000–M010 numbers below are **provisional**. The design uses change groups [A]–[J] (`docs/design/06-data-design.md` §6.4). Final migration IDs are assigned in the migration phase, after the live schema has been compared with `schema.sql`.

| # | Migration | Change | Reason | Risk |
|---|---|---|---|---|
| M000 | `000_baseline.sql` | Current `schema.sql` DDL without seeds; runner marks it applied on the existing DB without executing it | Start versioning | Live DB may differ, so diff it first (`pg_dump --schema-only`) |
| M001 | `001_migrations_table.sql` | `schema_migrations(version, applied_at)` | Runner | none |
| M002 | `002_auth.sql` | `teachers.password_hash TEXT`; `students.password_hash TEXT`, `students.is_active BOOLEAN DEFAULT TRUE` | bcrypt, student auth | Plaintext column kept until all rows are hashed (drop in M010) |
| M003 | `003_lab_occurrence.sql` | `active_lab_sessions`: `created_by INT → teachers`, `cancelled_at TIMESTAMPTZ`, `ended_at TIMESTAMPTZ`, `attendance_finalized_at TIMESTAMPTZ`; `CHECK (end_time > start_time) NOT VALID` | Fix end-lab semantics, teacher linkage | Existing invalid rows: clean up first, then `VALIDATE` |
| M004 | `004_participations.sql` | New `lab_participations(participation_id, lab_session_id → active_lab_sessions, usn → students, first_joined_at, last_seen_at, UNIQUE(lab_session_id, usn))` | Reconnection, attendance | none (new) |
| M005 | `005_connections.sql` | `student_lab_sessions` add `participation_id → lab_participations`, `last_seen_at TIMESTAMPTZ`, `close_reason TEXT`, `client_platform TEXT`, `client_host TEXT`, `agent_version TEXT`; partial unique index `ON (usn) WHERE logout_time IS NULL` | One open connection per student | **Index creation fails if duplicate open rows exist.** Run the cleanup script first |
| M006 | `006_events.sql` | `activity_logs` add `event_id UUID UNIQUE`, `participation_id`, `occurred_at TIMESTAMPTZ`, `received_at TIMESTAMPTZ DEFAULT now()`, `seq BIGINT`, `cwd TEXT`, `exit_code INT`, `shell TEXT`, `redacted BOOL`. `file_snapshots` add `event_id UUID UNIQUE`, `participation_id`, `event_type TEXT CHECK IN ('baseline','created','modified','deleted')`, `relative_path TEXT`, `size BIGINT`, `truncated BOOL`, `is_binary BOOL`, `occurred_at`, `received_at`, `seq` | Event store, idempotency | Tables are unused today, so low risk |
| M007 | `007_attendance.sql` | `attendance_records(lab_session_id, usn, status, connected_seconds, first_joined_at, last_seen_at, computed_at, PRIMARY KEY(lab_session_id, usn))` | Frozen attendance, history | none |
| M008 | `008_indexes.sql` | Indexes on FKs and time columns (`student_lab_sessions(usn)`, `(participation_id)`, `activity_logs(participation_id, occurred_at)`, `file_snapshots(participation_id, occurred_at)`, `active_lab_sessions(start_time, end_time)`) | Performance | Brief lock on small tables |
| M009 | *(deferred, Phase 9)* | Convert legacy `TIMESTAMP` columns to `TIMESTAMPTZ` using an explicit `AT TIME ZONE '<server tz>'` | Timezone correctness | Reinterprets existing data; needs a backup |
| M010 | *(deferred, Phase 9)* | Drop `teachers.password` after all rows are hashed | Remove plaintext | Irreversible; needs a backup |

`lab_sessions.is_active` and `time_adjustments` are left untouched (not in scope; no destructive change).

## 6. API changes

### Kept (contract-compatible)
`POST /api/login`, `GET /api/me`, `GET /api/health` (no error detail leak), `POST /api/start-lab`, `POST /api/end-lab` (semantics fixed), `GET /api/current-lab`, `GET /api/next-lab`, `GET /api/active-sessions` (DB-backed, same fields + extras), `GET /api/attendance` (same default shape).

### Legacy: disabled by default (C4)
`POST /api/start-session`, `/api/end-session`, `/api/log-command`, `/api/log-file`.

**Consequence:** once the hardening change ships, the current `start_lab.sh` flow stops working unless an operator sets `LEGACY_STUDENT_API=true`. This is intentional.

| Stage | When | Action |
|---|---|---|
| R1 Disable | Security-hardening phase | Routes are registered only if `LEGACY_STUDENT_API=true` (default `false`). When enabled: input validation, `Deprecation: true` + `Sunset` response headers, a warning logged per call, a startup warning |
| R2 Freeze | Agent available | No new features or fixes except security fixes. `scripts/legacy/start_lab_legacy.sh` documented as transition-only |
| R3 Remove | After the two-laptop validation matrix passes and you approve | Delete the legacy route module and flag. Remove `scripts/legacy/*`. Keep read-only display of historical flat-file logs in `sessions/` (or migrate them into DB, OD-15) |
| R4 Clean | After R3 | Remove the legacy-only README sections. Document the removal in a changelog |

### New — agent (student JWT, `role: 'student'`)
| Endpoint | Body / response | Notes |
|---|---|---|
| `POST /api/agent/login` | `{login_id, password, platform, hostname, agent_version}` → `{token, expires_in, participation_id, connection_id, resumed, lab:{lab_session_id, start_time, end_time}, server_time}` | `403 NO_ACTIVE_LAB` with `next_lab` info; rate-limited; generic error on bad credentials |
| `GET /api/agent/status` | → `{state: active|ending|ended|revoked, lab_end_time, server_time}` | Heartbeat; updates `last_seen_at` |
| `POST /api/agent/events` | `{events:[envelope…]}` (≤ 100 events / 512 KB) → `{accepted:[], duplicate:[], rejected:[{event_id, reason}]}` | Idempotent; window check; connection/participation from the token |
| `POST /api/agent/logout` | `{reason}` → `204` | Closes the connection (`close_reason`) |

### New — teacher (teacher JWT, `role: 'teacher'`)
| Endpoint | Purpose |
|---|---|
| `GET /api/participations/:id/events?after=<cursor>&limit=` | Incremental timeline for the student modal |
| `GET /api/labs/:labSessionId/attendance` | present/late/partial/absent |
| `GET /api/labs` , `GET /api/labs/:labSessionId` | History |
| `GET /api/students?q=` | Registry + search (wires the dead search box) |
| `GET /api/students/:usn/history` | Student-wise history |

The teacher and student tokens carry `role`. `requireAuth(role)` stops a student token from calling teacher routes.

## 7. Security improvements

| # | Improvement | Fixes |
|---|---|---|
| SEC-1 | Mandatory `JWT_SECRET` (≥ 32 bytes); the server refuses to start without it | TD-01 |
| SEC-2 | bcrypt hashing for teachers and students; rehash-on-login migration path | TD-02 |
| SEC-3 | Strict integer validation + DB existence check for every `session_id` / id parameter; no user input in filesystem paths | TD-03 |
| SEC-4 | Student authentication and connection-bound tokens; server derives identity from the token, never the body | TD-04, TD-05 |
| SEC-5 | Role-based authorisation (`teacher` / `student`) | — |
| SEC-6 | CORS allow-list (`CORS_ORIGINS`); `helmet`-equivalent headers; JSON body size limits; login rate limiting | TD-06 |
| SEC-7 | Central error handler; no `error.message` to clients; structured server logs | S7 |
| SEC-8 | Server-side session window enforcement and expiry reaper | TD-12 |
| SEC-9 | Command-line secret redaction; prompts never captured; token kept in memory only | Req. 7 |
| SEC-10 | Workspace scope guard; agent data dir excluded; size caps | Req. 7 |
| SEC-11 | Dev seed contains only clearly fake data; plaintext teacher seed removed from tracked files | schema.sql seed |
| SEC-12 | Documented limitations: not tamper-proof, plain HTTP on LAN (HTTPS optional) | honesty |

## 8. Dependency impact

| Component | New runtime deps | New dev deps |
|---|---|---|
| Backend | none required (`bcryptjs` already present). Optional: `express-rate-limit`, `helmet` (or ~30 lines of in-house middleware) | `supertest` |
| Agent | **none** | none (`node:test`) |
| Frontend | none | `vitest` (pure-logic tests only) |
