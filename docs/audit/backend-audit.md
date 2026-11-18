# Backend Audit

**Stack:** Node.js (CommonJS, plain JavaScript — no TypeScript), Express 4.22, `pg` 8.20 Pool, `jsonwebtoken` 9.
**Structure:** everything lives in `backend/server.js` (435 lines). There are **no** separate routes, controllers, services, repositories, models, validators or middleware modules.

## Layering

| Layer | Exists? | Where |
|---|---|---|
| Routes | inline | `app.get/post(...)` in `server.js` |
| Controllers | inline | anonymous async handlers |
| Services / business logic | inline | mixed into handlers (e.g. `/api/start-session` does lookup + validation + insert + path update) |
| Data access | inline | raw SQL strings via `pool.query` |
| Middleware | 1 function | `requireAuth` (`server.js:20-33`) |
| Config | partial | `dotenv` + hard-coded values |
| Error handling | per-handler try/catch | no central error middleware |

## Endpoint inventory

| # | Method & path | Auth | Purpose | Used by | Status |
|---|---|---|---|---|---|
| 1 | `POST /api/login` | none | Teacher login, returns 12h JWT | Frontend | **DEFECTIVE** (plaintext passwords, see S1/S2) |
| 2 | `GET /api/me` | JWT | Echo token payload | Nobody | PARTIAL (works; unused) |
| 3 | `GET /api/health` | none | `SELECT NOW()` | `track_files.sh` heartbeat | VERIFIED by code; leaks `error.message` |
| 4 | `GET /api/active-sessions` | JWT | Open student sessions + full log file contents | Frontend (5 s poll) | PARTIAL (works; scaling & sync I/O issues) |
| 5 | `POST /api/lab/start` | JWT | Sets `lab_sessions.is_active=TRUE` | Nobody | DEFECTIVE / dead (flag is never read) |
| 6 | `POST /api/lab/stop` | JWT | Sets `lab_sessions.is_active=FALSE` | Nobody | DEFECTIVE / dead |
| 7 | `POST /api/time-adjustment` | JWT | Inserts `time_adjustments` row | Nobody | DEFECTIVE / dead (never consulted) |
| 8 | `POST /api/start-lab` | JWT | Insert `active_lab_sessions` (now or scheduled) | Frontend | PARTIAL (see B1–B4) |
| 9 | `POST /api/end-lab` | JWT | End running/scheduled session, close ALL student sessions | Frontend | DEFECTIVE (see B5) |
| 10 | `GET /api/current-lab` | **none** | Current active window | Frontend, student poller | VERIFIED by code |
| 11 | `GET /api/next-lab` | JWT | Next scheduled session | Frontend | VERIFIED by code |
| 12 | `GET /api/attendance` | JWT | Students present at end of latest session | Frontend | PARTIAL (see B7) |
| 13 | `POST /api/start-session` | **none** | Student join (by `login_id`) | `start_lab.sh` | PARTIAL (no auth, race) |
| 14 | `POST /api/end-session` | **none** | Student leave | `start_lab.sh` cleanup | DEFECTIVE (anyone can end anyone) |
| 15 | `POST /api/log-command` | **none** | Append to `sessions/<id>_commands.log` | `.bash_init` | DEFECTIVE (path traversal, no session check) |
| 16 | `POST /api/log-file` | **none** | Append to `sessions/<id>.log` | `track_files.sh` | DEFECTIVE (path traversal, no session check) |

## Authentication

- `requireAuth` (`server.js:20-33`): Bearer token, `jwt.verify`, sets `req.user`. Logic is correct.
- **S1 — Hard-coded JWT secret (Critical).** `server.js:17` falls back to a literal string, and `JWT_SECRET` is absent from `backend/.env`, so the fallback **is in use**. Anyone with the source can forge teacher tokens.
- **S2 — Plaintext password comparison (Critical).** `server.js:57` uses `teacher.password !== password`; `bcryptjs` is imported (`server.js:14`) but never used. `db/schema.sql:70` seeds a plaintext password. Not a timing-safe comparison either.
- No student authentication at all (identity = client-supplied `login_id`).
- No roles (teacher only), no logout/revocation, no rate limiting on `/api/login`.

## Security findings

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| S1 | Critical | Hard-coded JWT secret in use | `server.js:17`, `backend/.env` lacks `JWT_SECRET` |
| S2 | Critical | Plaintext passwords | `server.js:57`, `schema.sql:70` |
| S3 | High | **Path traversal / arbitrary file append**: `session_id` from the request body is put directly into `path.join(__dirname,'../sessions', `${session_id}.log`)`. A value like `../../x` appends to any writable `*.log` / `*_commands.log` path. Unauthenticated. | `server.js:396`, `server.js:413` |
| S4 | High | Student endpoints unauthenticated; `session_id` not checked against DB or owner → log injection into another student's session, ending another student's session | `server.js:329-419` |
| S5 | High | Student identity spoofing: anyone can `POST /api/start-session {"login_id":"<anyone>"}` | `server.js:329-369`, `start_lab.sh:18` |
| S6 | Medium | `cors()` with no origin restriction; server binds `0.0.0.0` | `server.js:11`, `server.js:421` |
| S7 | Medium | Internal error messages returned to clients (`details: error.message`) | `server.js:104,235,321,367,400,417` |
| S8 | Medium | No request body size limits beyond Express default, no validation library, no rate limiting, no security headers (helmet) | whole file |
| S9 | Low | `start-lab` builds SQL by string interpolation. Currently safe because the value passes through `new Date(...).toISOString()` (throws on invalid input), but the pattern is fragile | `server.js:223-226` |

## Business-logic findings

| ID | Finding | Evidence |
|---|---|---|
| B1 | `lab_id` hard-coded to `1` in `start-lab` and `start-session`; sessions not linked to the teacher who created them. Multi-lab / multi-teacher impossible | `server.js:226`, `server.js:356` |
| B2 | No overlap check: multiple active/scheduled `active_lab_sessions` can coexist | `server.js:218-237` |
| B3 | `duration` not validated (negative, zero, non-numeric → DB error 500) | `server.js:220,228` |
| B4 | Scheduling in the past is accepted and reported as `active` | `server.js:230-232` |
| B5 | `end-lab` closes **every** open `student_lab_sessions` row globally, and for a *scheduled* (future) session sets `end_time = NOW()` < `start_time` → invalid interval stored | `server.js:246-257` |
| B6 | When a lab expires naturally (end_time passes) student sessions are **not** closed. They stay "Active" on the dashboard, and a crashed student script leaves an open row so the student gets `409 Session already active` on retry until the teacher ends a lab | `server.js:115-127`, `server.js:347-351` |
| B7 | Attendance = students whose session overlaps the end of the *latest* `active_lab_sessions` row (by id, which may be a future scheduled row). Student sessions are not FK-linked to the lab occurrence, so attendance is time-overlap guesswork; no absent list | `server.js:308-323` |
| B8 | Duplicate-session check and insert are not atomic (race → two open sessions) | `server.js:348-358` |
| B9 | `time_adjustments` written but never read; `lab_sessions.is_active` written but never read | `server.js:163-210` |
| B10 | `session_log_file_path` stores an absolute server path; `_commands.log` path is never stored | `server.js:362-363` |

## Data access and resource handling

- Single global `Pool`, `database` hard-coded (`server.js:89-91`); other PG params come implicitly from `PG*` env vars via `pg` defaults.
- `pool.on('error')` → `process.exit(-1)` (`server.js:93-96`): any idle-client error kills the server. No graceful shutdown.
- `/api/active-sessions` does **synchronous** `fs.readFileSync` of entire log files for every student on every 5 s poll per dashboard, and `console.log`s each path (`server.js:129-151`). Cost grows linearly with log size × students × viewers; blocks the event loop.
- `/api/log-*` use `fs.appendFileSync` (blocking).
- Monitoring data is stored in **flat files**, not in the DB, though `activity_logs` and `file_snapshots` tables exist.
- No transactions anywhere.

## Quality assessment

| Criterion | Rating | Notes |
|---|---|---|
| Organisation / modularity | Poor | One file; `require`s scattered mid-file (`server.js:14-15`, `108-109`) |
| Encapsulation | None | No classes/modules; global `pool`, global constants |
| Separation of concerns | Poor | HTTP, SQL, file I/O and rules mixed in each handler |
| Coupling | High | Backend coupled to on-disk layout `../sessions` and to shell script text formats |
| Cohesion | Low | Unrelated concerns share a file |
| Error handling | Weak | Generic 500s, some leak internals, no logging framework |
| Security | Poor | See S1–S8 |
| Maintainability | Fair (small size) / Poor (structure) | Easy to read today; hard to extend safely |
