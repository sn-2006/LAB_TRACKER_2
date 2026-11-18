# Phase 3 Preparation Report: Safety Net and Structure

Date: 2026-11-18 · Status: **awaiting approval** · Scope: preparation only.

Nothing in this stage changed application code, configuration, dependencies, the database or Git. The only file edits are documentation: this report, and finding TD-48 added to `docs/audit/technical-debt.md`.
Secret values, passwords and student data are not reproduced anywhere in this report. Findings give file:line and kind only.

---

## 1. Current project safety assessment

### 1.1 Inspection results (2026-11-18)

| Check | Result |
|---|---|
| Git repository | **None** (`fatal: not a git repository`). Git 2.55 is available |
| Existing `.gitignore` | 4 lines (CRLF): `node_modules/`, `sessions/`, `.env`, `*.log` |
| What it already covers | All three `.env` files (a pattern without `/` matches at every level); `sessions/` **and** `scripts/sessions/`; all `*.log` |
| What it misses | `lab_users/` (student work + rcfiles with LAN IPs), `frontend/dist/` (build output), root `package-lock.json` (empty), backups, `.env.*` variants, OS/editor files |
| Application files (excluding `node_modules`, `docs`) | 40 files; unchanged since the Phase 0 audit |
| Docs | 57 files (`docs/audit`, `docs/requirements`, `docs/design`) |
| `backend/.env` keys | `PORT, PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE`. **`JWT_SECRET` absent** → the hard-coded fallback in `server.js:17` is the live signing secret |
| DB config facts (values not shown) | `PGDATABASE` equals the hard-coded `lab_tracker` (`server.js:89-91`); `PGHOST` is local; `PGPASSWORD` set |
| PostgreSQL client tools | `pg_dump`, `pg_restore`, `psql` 18.4 present |
| Line endings | **All `.sh` files are CRLF** (new finding **TD-48**). Git Bash tolerates CRLF (verified); standard Linux Bash fails on a CRLF shebang (expected, not verified here) |

### 1.2 Sensitive content found in files that would otherwise be committed

Automated scan of 80 candidate files (all files except `node_modules`, `.env`, `frontend/dist`, `lab_users`, `sessions`, lockfiles), looking for private IPs, emails, USNs, teacher seed inserts, password/secret literals and personal paths:

| Location | Kind | Risk | Handling (§4, §2) |
|---|---|---|---|
| `db/schema.sql:70` | Teacher seed INSERT with **plaintext password** + email | High: password would enter Git history permanently | Split out before the first commit (§4) |
| `db/schema.sql:72-74, 85` | Student seed rows: names, login IDs, USNs, emails (may be real people) | Medium: personal data | Moved out with the seeds (§4) |
| `backend/server.js:17` | Literal fallback JWT secret, **currently the live secret** | High once in history: anyone with the repo can forge teacher tokens | You set `JWT_SECRET` in `backend/.env` before the first commit (§4.3) |
| `docs/audit/*.md` (9 lines) | OS usernames from `lab_users/` folder names and a personal macOS path | Low: personal identifiers | Replace with `<student-a>`, `<student-b>`, `/Users/<user>` before commit (§2.4) |
| `docs/design/diagrams/obj-active-lab-snapshot.puml:26,31,36` | Fictional USNs in the real college format | Low: could collide with real students | Change to an impossible college code (`1XX24CS101`…) (§2.4) |
| `frontend/fix.py:3,42` | Personal absolute path | Low | File archived, not committed (§2.3) |
| `scripts/config.sh:5` | `192.168.1.100` in a comment | None: generic documentation example | Keep |
| `lab_users/*/.bash_init` | Real LAN IPs + session IDs | Medium | Directory excluded |
| `lab_users/<student-a>/hello.txt`, `sessions/*`, `scripts/sessions/*` | Student work and activity logs | Medium: student data | Excluded |

### 1.3 Overall assessment

The project can be put under version control safely, provided four things happen *before* `git init` / the first `git add`:
1. Seed data is split out of `schema.sql`.
2. `JWT_SECRET` is set by you.
3. The ignore rules are extended.
4. The docs are de-identified.

A pre-commit verification script (§9, step G6) proves that none of the sensitive values is in the staged content, reporting counts only.

---

## 2. Proposed Git file list

### 2.1 Commit (first commit: application baseline, 22 files)

| Path | Notes |
|---|---|
| `.gitignore` | Extended (§3) |
| `.gitattributes` | **New**: line-ending rules (§3.2) |
| `.env.example` | Placeholders only |
| `README.md` | Seed instructions updated to the split files (§4) |
| `backend/package.json`, `backend/package-lock.json` | Lockfile committed for reproducible installs |
| `backend/server.js` | Unchanged code |
| `backend/.env.example` | Placeholders only; `JWT_SECRET=` line added as documentation (no value) |
| `frontend/package.json`, `frontend/package-lock.json`, `frontend/index.html`, `frontend/vite.config.js` | Unchanged |
| `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/index.css` | Unchanged |
| `db/schema.sql` | **DDL only** (lines 1-67 of today's file + header comment) |
| `db/seeds/dev_seed.example.sql` | **New**: fictional, clearly fake seed (§4) |
| `scripts/config.sh`, `scripts/start_lab.sh`, `scripts/track_files.sh` | Unchanged content, LF line endings (§3.2) |
| `test_prompt.sh`, `test_validation.sh` | Manual experiment scripts kept for reference (see decision D-G4) |

### 2.2 Commit (second commit: documentation)

`docs/audit/**`, `docs/requirements/**`, `docs/design/**`, `docs/implementation/**` (after de-identification, §2.4).

### 2.3 Must be excluded

| Path | Reason |
|---|---|
| `.env`, `backend/.env`, `frontend/.env` | Secrets / environment |
| `lab_users/**` | Student work; generated rcfiles with LAN IPs and session IDs |
| `sessions/**`, `scripts/sessions/**`, `*.log` | Student activity logs / legacy artefacts |
| `frontend/dist/**` | Generated build output (verified identical to a fresh build in Phase 0) |
| `**/node_modules/**` | Installed dependencies |
| `/package-lock.json` (root) | Empty lockfile with no `package.json` |
| `db/seeds/*.local.sql` | The real seed data moved out of `schema.sql` (§4) |
| `backups/`, `*.dump` | Database backups (Phase 3B) |
| `archive/**` | Obsolete files, moved (never deleted): `a.c`, `dummy.txt` (both empty), `frontend/fix.py` (personal path, obsolete), `test_track.sh` (destructive `rm -f lab_users/<student-b>/*`, obsolete), `test_validation2.sh` (byte-identical duplicate) |

### 2.4 Pre-commit documentation de-identification (docs only)

| File | Change |
|---|---|
| `docs/audit/project-inventory.md`, `monitoring-audit.md`, `testing-audit.md`, `implementation-status.md`, `revised-implementation-roadmap.md`, `frontend-audit.md` | OS usernames (student folder names) → `<student-a>` / `<student-b>`; personal macOS path → `/Users/<user>`; real-format USN in an artefact file name → `<USN>` |
| `docs/design/diagrams/obj-active-lab-snapshot.puml` | Fictional USNs in the real college format → impossible college code `1XX24CS101/102/103` |
| This report | De-identified the same way |

---

## 3. `.gitignore` changes

### 3.1 Proposed `.gitignore` (replaces the 4-line file; LF endings)

```gitignore
# --- dependencies ---
node_modules/

# --- environment & secrets ---
.env
.env.*
!.env.example
*.pem
*.key

# --- runtime data: student work and activity logs (never commit) ---
/lab_users/
sessions/
*.log

# --- generated build output ---
/frontend/dist/

# --- database backups and real seed data ---
/backups/
*.dump
/db/seeds/*.local.sql

# --- local agent data (development) ---
.lab-agent/

# --- archived obsolete files (kept locally, not versioned) ---
/archive/

# --- empty root lockfile (no root package.json) ---
/package-lock.json

# --- OS / editor ---
.DS_Store
Thumbs.db
*.swp
.vscode/
.idea/
```

### 3.2 Proposed `.gitattributes` (new; fixes TD-48 in the repository)

```gitattributes
* text=auto
*.sh   text eol=lf
*.ps1  text eol=crlf
*.cmd  text eol=crlf
*.sql  text eol=lf
*.puml text eol=lf
```

Effect: shell scripts are stored and checked out with LF, so they run on Linux. The *working copies* on this laptop are renormalised once (`git add --renormalize .`); only the line endings change. Git Bash continues to work (it accepts both).

---

## 4. Seed-password handling plan

**Goal:** the plaintext seed password, the seed personal data and the live JWT secret never appear in any Git object.

### 4.1 Recommended option (S1): split seeds out before `git init`

| Step | Action | Who |
|---|---|---|
| S1.1 | Create `db/seeds/dev_seed.local.sql` containing **exactly** today's seed block (`schema.sql` lines 69-85, unchanged), so nothing is lost and the local DB can be rebuilt as before | me |
| S1.2 | Reduce `db/schema.sql` to the DDL (lines 1-67), plus a header comment pointing to `db/seeds/` | me |
| S1.3 | Create `db/seeds/dev_seed.example.sql` with clearly fictional data: one teacher with login `teacher.demo` and password `CHANGE_ME_BEFORE_USE` (a documented placeholder, not a secret; replaced by bcrypt hashes in Phase 4), one lab, three fictional students (`1XX24CS901..903`, `*@example.invalid`) and one demo session | me |
| S1.4 | Update the README "PostgreSQL Setup" section: run `schema.sql`, then **either** your local seed **or** the example seed | me |
| S1.5 | Confirm `*.local.sql` is ignored (`git check-ignore -v db/seeds/dev_seed.local.sql` must print the rule) **before** the first `git add` | me (after `git init`) |
| S1.6 | Verify the staged content (§9 G6): a script reads the password value from the local seed file in memory and searches the staged blobs, printing **only a count**, which must be 0 | me |

These steps edit only `db/schema.sql` (a DDL file not loaded by the application at runtime) and documentation. The live database is untouched.

### 4.2 Alternatives (not recommended)
- **S2:** leave `db/schema.sql` out of the first commit until it is split. This creates a history with no schema.
- **S3:** replace only the password value in place. Personal seed data would still be committed.

### 4.3 JWT fallback secret (`server.js:17`)

The literal stays in `server.js` during Phase 3, because removing it changes behaviour (the server would refuse to start without `JWT_SECRET`); Phase 4 removes it. To make the committed literal worthless as a secret:
- **You** add `JWT_SECRET=<random 32+ bytes>` to `backend/.env` before the first commit. I don't edit `.env` files. A suitable value can be generated locally with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- Effect: teachers must log in again once. Nothing else changes.
- **Verification without revealing the secret:** the backend still starts, and a token signed with the literal is rejected by `/api/me`. I'll run this check after approval.

### 4.4 Weak live password
If the live teacher account uses the same seed password, it should be changed after Phase 4 introduces hashing. I'm noting this as a risk; no action in Phase 3.

---

## 5. Database backup and schema comparison plan (Phase 3B)

### 5.1 Facts
- The backend connects with `pg` defaults from the `PG*` variables in `backend/.env` and a hard-coded database `lab_tracker` (they match).
- The client tools are 18.4. `pg_dump` refuses servers newer than itself, so step B1 checks the server version first.

### 5.2 Backup (requires your approval; read-only on the DB)

| Step | Command (run from `backend/`, environment loaded from `.env` without echoing values) | Output |
|---|---|---|
| B1 | `psql -d lab_tracker -Atc "select version()"` with `PGOPTIONS='-c default_transaction_read_only=on'` | Server version (must be ≤ 18.x) |
| B2 | `pg_dump -d lab_tracker -Fc --no-owner --no-privileges -f <BACKUP_DIR>/lab_tracker_<yyyymmdd_hhmm>.dump` | Full logical backup |
| B3 | `pg_dump -d lab_tracker --schema-only --no-owner --no-privileges -f <BACKUP_DIR>/lab_tracker_schema_<ts>.sql` | Live DDL for comparison |
| B4 | `pg_restore --list <dump> > <dump>.toc` and `sha256sum <dump>` | Proof the archive is readable; checksum |
| B5 *(optional, needs CREATE DATABASE approval)* | Restore into `lab_tracker_restore_check`, compare row counts, drop it | Proven restorable |

`<BACKUP_DIR>`: recommended **outside the repository** (e.g. `%USERPROFILE%\LabTrackerBackups\`). If kept inside, `/backups/` is ignored. Backups contain student data and the seed password, so they must never be shared.

### 5.3 Schema comparison (read-only, catalog queries only, no row data)

Every session uses `PGOPTIONS='-c default_transaction_read_only=on'`.

```sql
-- C1 tables & columns
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position;
-- C2 constraints (PK/FK/UNIQUE/CHECK)
SELECT conrelid::regclass AS tbl, conname, contype, pg_get_constraintdef(oid)
FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
-- C3 indexes
SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2;
-- C4 other objects that schema.sql does not declare
SELECT 'view' k, table_name FROM information_schema.views WHERE table_schema='public'
UNION ALL SELECT 'trigger', trigger_name FROM information_schema.triggers WHERE trigger_schema='public'
UNION ALL SELECT 'function', routine_name FROM information_schema.routines WHERE routine_schema='public'
UNION ALL SELECT 'extension', extname FROM pg_extension;
-- C5 settings that affect TIMESTAMP behaviour
SHOW timezone;
```

A local script compares C1–C3 with the DDL in `db/schema.sql` and writes `docs/implementation/schema-comparison.md`: missing or extra tables and columns, type, nullability and default differences, and constraint and index differences. If the live DB differs, `diagrams/er-as-is.puml` is updated to the **live** schema, and the change-group preconditions in `docs/design/06-data-design.md` are re-checked.

### 5.4 Data-integrity counts (aggregates only; inform cleanup and migration preconditions)

```sql
SELECT 'teachers' t, count(*) FROM teachers UNION ALL SELECT 'students', count(*) FROM students
UNION ALL SELECT 'active_lab_sessions', count(*) FROM active_lab_sessions
UNION ALL SELECT 'student_lab_sessions', count(*) FROM student_lab_sessions
UNION ALL SELECT 'activity_logs', count(*) FROM activity_logs
UNION ALL SELECT 'file_snapshots', count(*) FROM file_snapshots;
-- precondition for change group [E] (one open connection per student)
SELECT count(*) FROM (SELECT usn FROM student_lab_sessions WHERE logout_time IS NULL GROUP BY usn HAVING count(*)>1) d;
-- precondition for change group [C] (CHECK end_time > start_time)
SELECT count(*) FROM active_lab_sessions WHERE end_time <= start_time;
-- legacy interpretation (06-data-design §6.5)
SELECT is_active, (end_time <= start_time) AS invalid, count(*) FROM active_lab_sessions GROUP BY 1,2;
SELECT count(*) FROM student_lab_sessions WHERE logout_time IS NULL;            -- ghost open sessions
SELECT count(*) FROM teachers WHERE password LIKE '$2%';                        -- already hashed?
SELECT count(*) FROM student_lab_sessions WHERE lab_id IS DISTINCT FROM 1;      -- hard-coded lab assumption
```

### 5.5 Migration requirements derived

Each change group [A]–[J] in `06-data-design.md` §6.4 gets a precondition result: zero duplicates → [E] safe; zero invalid intervals → [C] can be validated directly; otherwise the cleanup tool (FR-AD-07) runs first, as a dry run, with your approval. No migration is written or run in Phase 3.

---

## 6. Backend refactoring plan (Phase 3C): no API behaviour change

### 6.1 Principle

This is a **pure structural move**. Every endpoint keeps its path, method, authentication, SQL text, status codes, response bodies (including today's known defects), console output and startup behaviour. Defect fixes belong to Phase 4 (security) and Phase 6 (semantics) and are deliberately **not** made here. Each such defect is marked `// KNOWN DEFECT (TD-xx) — fixed in Phase N` at its new location.

### 6.2 Target structure

```
backend/
├── server.js                        entry: create app, listen 0.0.0.0, print LAN IPs (as today)
└── src/
    ├── app.js                       createApp(): cors(), express.json(), mounts routers in today's order
    ├── config.js                    dotenv (same cwd-relative .env), PORT, JWT_SECRET (fallback kept until Phase 4)
    ├── db/database.js               Pool({ database: 'lab_tracker' }) + on('error') → exit(-1) (unchanged)
    ├── middleware/require-auth.js   requireAuth (server.js:20-33)
    ├── routes/                      HTTP layer (route handlers act as controllers, matching the UML *Routes classes)
    │   ├── auth.routes.js           POST /api/login, GET /api/me
    │   ├── health.routes.js         GET /api/health
    │   ├── lab.routes.js            start-lab, end-lab, current-lab, next-lab, lab/start*, lab/stop*, time-adjustment*
    │   ├── monitoring.routes.js     GET /api/active-sessions
    │   ├── attendance.routes.js     GET /api/attendance
    │   └── legacy-student.routes.js start-session, end-session, log-command, log-file (still enabled in Phase 3)
    ├── services/                    auth, lab-session, monitoring-query, attendance, legacy-student
    ├── repositories/                teacher, lab-session, lab-definition*, student-session, attendance, time-adjustment*
    ├── utils/session-log-files.js   path building + read/append (verbatim behaviour)
    ├── utils/network.js             LAN IP listing
    └── domain/                      pure classes (§7), NOT wired into request paths in Phase 3
backend/test/
    ├── domain/*.test.js             unit tests (§7)
    └── characterisation/            golden-master harness (§6.5)
```
`*` = dead features kept untouched (OD-07).

### 6.3 Line-by-line move map (`backend/server.js`, 435 lines)

| Lines | Content | New location |
|---|---|---|
| 1, 8, 17 | dotenv, PORT, JWT_SECRET (+fallback) | `src/config.js` |
| 3-5, 7, 10-12, 14-15 | requires, app creation, cors/json | `src/app.js` |
| 20-33 | `requireAuth` | `src/middleware/require-auth.js` |
| 39-71 | `POST /api/login` | `routes/auth.routes.js` → `services/auth.service.js` → `repositories/teacher.repository.js` |
| 77-79 | `GET /api/me` | `routes/auth.routes.js` |
| 83-86 | commented-out Pool | removed (dead comment; no behaviour) |
| 89-96 | Pool + error → exit | `src/db/database.js` |
| 99-106 | `GET /api/health` | `routes/health.routes.js` |
| 108-109 | fs/path requires | `utils/session-log-files.js` |
| 115-157 | `GET /api/active-sessions` | `routes/monitoring.routes.js` → `services/monitoring-query.service.js` → `repositories/student-session.repository.js` + `utils/session-log-files.js` |
| 163-191 | `/api/lab/start`, `/api/lab/stop` | `routes/lab.routes.js` → `repositories/lab-definition.repository.js` |
| 197-210 | `/api/time-adjustment` | `routes/lab.routes.js` → `repositories/time-adjustment.repository.js` |
| 218-237 | `POST /api/start-lab` (incl. interpolated `startExpr`, kept verbatim) | `routes/lab.routes.js` → `services/lab-session.service.js` → `repositories/lab-session.repository.js` |
| 243-263 | `POST /api/end-lab` | same |
| 270-302 | `current-lab`, `next-lab` | same |
| 308-323 | `GET /api/attendance` | `routes/attendance.routes.js` → `services/attendance.service.js` (legacy query) → `repositories/attendance.repository.js` |
| 329-419 | legacy student endpoints | `routes/legacy-student.routes.js` → `services/legacy-student.service.js` → `repositories/student-session.repository.js` + `utils/session-log-files.js` |
| 421-435 | listen + LAN IPs | `server.js` + `utils/network.js` |

Behaviour details explicitly preserved:
- route registration order;
- `dotenv` loading from the working directory;
- `PGDATABASE` ignored;
- `console.log("Reading:", …)`;
- error JSON, including leaked `details`;
- `/api/current-lab` stays unauthenticated;
- legacy endpoints stay enabled;
- `process.exit(-1)` on pool error;
- `0.0.0.0` bind.

### 6.4 Steps (each is one small commit after Git exists; each must pass the golden-master suite unchanged)

| Step | Change | Reversible by |
|---|---|---|
| R0 | Build the harness; capture the golden master from the **original** `server.js` | n/a (no app change) |
| R1 | Extract `config.js`, `db/database.js`, `app.js`; `server.js` becomes the entry | `git revert` |
| R2 | Extract `requireAuth` | revert |
| R3 | Move routes into the six routers (handlers verbatim) | revert |
| R4 | Extract repositories (SQL verbatim) and services (logic verbatim) | revert |
| R5 | Add domain classes + unit tests (§7). No wiring | revert |
| R6 | Add the `"test"` script to `backend/package.json` (`node --test`). No new dependencies | revert |

### 6.5 How "no behaviour change" is verified without a database or new dependencies

The **golden-master characterisation harness** (`backend/test/characterisation/`, using only `node:test`, `node:http`/`fetch`, `fs`, `os`):

1. **Fake `pg`:** the harness puts a fake `pg` module into `require.cache` before loading the app. Its `Pool.query(text, params)` records every query and returns scripted rows keyed by normalised SQL. No network, no database.
2. **Isolated filesystem:** the backend is run from a copy in a temporary directory (sharing the real `node_modules`), so `../sessions` reads and writes go to a temp folder, never to the real `sessions/`.
3. **Fixed environment:** `PORT` is a free port; `JWT_SECRET` is a test value; `TZ=UTC`.
4. **Request suite (≈45 cases):**
   - every endpoint: happy path, missing fields, unauthenticated, invalid token, DB error, scheduled-vs-now start-lab, attendance;
   - legacy log endpoints: written into the temp folder only;
   - path-traversal *probe* inputs only against the temp copy, to record today's (defective) behaviour.
5. **Recorded per case:** HTTP status, normalised body (token `iat`/`exp` and timestamps masked), the ordered list of SQL text and parameters sent to the fake pool, and files created or changed in the temp folder.
6. **Golden master:** run against the original `server.js` (R0), saved as a JSON fixture. After every refactor step the same suite must produce an **identical** recording.

This runs the existing backend under a test harness. It never touches the live database or the real `sessions/` and `lab_users/` folders. Please approve this explicitly (D-T1).

---

## 7. Domain classes and unit-testing plan (Phase 3D)

### 7.1 Classes to implement (pure CommonJS modules under `backend/src/domain/`; no I/O, no Express, no `pg`)

Names and operations follow `docs/design/diagrams/cls-domain.puml` exactly. Private UML attributes become `#fields`. Read-only getters are added for persistence and serialisation (a convention not drawn in the UML).

| File | Class(es) | Operations (UML) | Notes |
|---|---|---|---|
| `enums.js` | Role, LabSessionState, ConnectionState, CloseReason, AttendanceStatus, FileChangeType, EventType, ShellType, AgentEventKind | — | `Object.freeze` |
| `errors.js` | DomainError | — | `code` property (e.g. `LAB_NOT_ACTIVE`) |
| `value-objects/time-interval.js` | TimeInterval | `seconds()`, `clipTo(window)`, `overlaps(other)`, `static unionSeconds(intervals)` | Used in UML signatures; added to the diagram as «datatype» |
| `value-objects/client-info.js`, `validation-result.js` | ClientInfo, ValidationResult | — | «datatype» |
| `clock.js` | SystemClock, FixedClock | `now()` | `Clock` interface (backend design) |
| `user.js` | User (abstract), Teacher, Student | `getId()`, `getRole()`, `verifyPassword(plain, hasher)`, `toClaims()`, `isActive()` | See deviation V1 |
| `lab.js` | Lab | — | |
| `lab-session.js` | LabSession | `getState(now)`, `isActiveAt(now)`, `isEndingAt(now, warningSeconds)`, `overlaps(other)`, `endEarly(now)`, `cancel(now)`, `markAttendanceFinalized(now)`, `getWindow()` | State chart `stm-lab-session` |
| `connection.js` | Connection | `getState(now, staleSeconds)`, `recordHeartbeat(now)`, `close(reason, at)`, `isOpen()`, `getInterval(now)` | State chart `stm-connection` |
| `participation.js` | Participation | `openConnection(client, now)`, `getOpenConnection()`, `connectedSeconds(window, countStale, staleSeconds)`, `close(now)` | Algorithm `act-attendance-computation` |
| `events/*.js` | MonitoringEvent (abstract), CommandEvent, FileEvent, AgentEvent | `getType()`, `validate(window)`, `validatePayload()` (protected), `toTimelineEntry()` | |
| `attendance/*.js` | AttendanceRecord, AttendancePolicy (contract), ThresholdAttendancePolicy, PresentAtEndPolicy | `classify(input)`, `getPolicyId()` | Thresholds injected (OD-01 pending) |
| `index.js` | re-exports | — | |

**Not in Phase 3** (later phases, per the roadmap): MonitoringEventMapper and services that use these classes (Phase 6), agent classes (Phase 7), frontend `formatDuration` (Phase 9, where frontend changes belong).

### 7.2 Deviations from the UML, to be reflected in the diagrams when implemented

| # | UML today | Implementation | Reason |
|---|---|---|---|
| V1 | `User.verifyPassword(plain : String) : Boolean` | `verifyPassword(plain : String, hasher : PasswordHasher) : Promise<Boolean>` | bcrypt comparison is asynchronous; injecting the hasher keeps the domain free of libraries. Not wired until Phase 4 |
| V2 | `TimeInterval`, `ClientInfo`, `ValidationResult` used as types only | Declared as «datatype» classes in `cls-domain.puml` | Diagram/code agreement |
| V3 | Getters not drawn | Read-only getters (`get startTime()`) | Repositories need read access; no setters |

### 7.3 Unit tests (`backend/test/domain/*.test.js`, `node --test`, no DB, no dependencies)

| Test file | Key cases | Traces to |
|---|---|---|
| `time-interval.test.js` | seconds; clip inside, partly outside, fully outside; union of overlapping, adjacent and disjoint intervals; empty list | FR-AT-01 |
| `lab-session.test.js` | `getState` at before/at start, middle, at/after end, cancelled; `endEarly` only when ACTIVE (else `LAB_NOT_ACTIVE`); `cancel` only when SCHEDULED, times unchanged; `isEndingAt` boundary; `overlaps` edge-touching vs overlapping; finalisation idempotence | FR-LM-03/04/06/07, FR-PC-10 |
| `connection.test.js` | ACTIVE → STALE at exactly `staleSeconds`; heartbeat returns to ACTIVE; `close` sets reason and time; closing twice → `CONNECTION_CLOSED`; interval of open vs closed connections | FR-PC-05..08, FR-PC-13 |
| `participation.test.js` | First `openConnection`; second open supersedes the first; `connectedSeconds` with reconnect gap, overlap, stale excluded vs included, clipping to the window; participation unaffected by stale | FR-PC-03/04/09, FR-AT-01/07 |
| `attendance-policy.test.js` | Threshold: absent, partial below threshold, present on time, late, exact boundaries (75.0 %, +10 min); PresentAtEnd: today's rule; `getPolicyId` stable; shared **contract test** run against both policies (LSP) | FR-AT-02/03, OD-01 |
| `monitoring-event.test.js` | `validate` rejects outside the window (± tolerance), accepts inside; FileEvent rejects `../` and absolute paths; CommandEvent rejects over-long commands; `toTimelineEntry` polymorphic output | FR-ED-06, PRIV-02, FR-TM-03/04 |
| `user.test.js` | `getRole`/`getId` per subclass; `verifyPassword` delegates to a fake hasher; `toClaims` never includes the hash | FR-TA-02, SEC-02 |

Target: about 70 test cases. Run with `cd backend && npm test` (after R6) or `node --test`. Coverage reported with `node --test --experimental-test-coverage` (built in; target ≥ 70 % for `src/domain`, NFR-MAIN-03).

---

## 8. Risks and unresolved decisions

### 8.1 Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Secret or student data committed by mistake | Medium without controls | Extended ignore rules; seed split; de-identification; staged-content scan (G6) before the first commit |
| Committed JWT literal used to forge tokens | High if `JWT_SECRET` is not set | You set `JWT_SECRET` before the first commit (§4.3); Phase 4 removes the fallback |
| Refactor silently changes API behaviour | Medium | Golden-master harness compares status, body, SQL and file effects on every step |
| Live DB differs from `schema.sql` | Unknown | Phase 3B comparison before any migration design is fixed |
| Backup contains sensitive data | Certain | Store outside the repo; ignored paths; never shared |
| Renormalising line endings touches all script files | Certain (EOL only) | Done in the first commit, so the history starts with LF; content otherwise identical |
| Fake-`pg` harness differs from real `pg` behaviour | Low | It tests our code's behaviour (requests and responses), not PostgreSQL. Real-DB tests stay deferred (OD-17) |
| Windows-only verification | Medium | Linux checks of the shell scripts are deferred to the two-laptop phase |

### 8.2 Decisions needed (each one blocks something)

| ID | Decision | Recommendation |
|---|---|---|
| **D-G1** (OD-16) | Approve the commit list (§2.1-2.2) and exclusion list (§2.3) | Approve |
| **D-G2** | Seed handling option | **S1** (split before `git init`) |
| **D-G3** | You add `JWT_SECRET` to `backend/.env` before the first commit | Yes |
| **D-G4** | `test_prompt.sh`, `test_validation.sh`: commit (as now proposed) or archive | Commit `test_validation.sh` (manual smoke); archive `test_prompt.sh` |
| **D-G5** | `.gitattributes` with LF for `.sh` and renormalisation | Approve (fixes TD-48 in the repo) |
| **D-G6** | Commit author identity. I won't use your account email without permission | Tell me the name/email to use, or run `git config user.name/user.email` yourself |
| **D-G7** | Branch name and remote | `main`; no remote until you decide (nothing is pushed) |
| **D-B1** | Approve the backup (B1–B4) and read-only catalog/count queries (§5.3–5.4). Who runs them: me with your environment, or you | I run them read-only; you choose `<BACKUP_DIR>` |
| **D-B2** | Optional restore test (B5) requires creating a temporary database | Optional; recommended once |
| **D-T1** | Approve the golden-master harness (§6.5), which executes the existing backend against a fake database in a temp copy | Approve |
| **D-T2** | Approve adding a `"test"` script to `backend/package.json` (no dependency change) | Approve |
| — | Still deferred: OD-17 (test DB, `supertest`); not needed for Phase 3 | — |

---

## 9. Exact next steps after approval

Order matters: Git safety first (G), then the database (B, can run in parallel with R0), then the refactor (R).

| # | Step | Gate |
|---|---|---|
| G1 | You add `JWT_SECRET` to `backend/.env` (D-G3); I verify the backend still starts and rejects tokens signed with the literal | D-G3 |
| G2 | Seed split S1.1–S1.4; de-identify docs (§2.4) | D-G1, D-G2 |
| G3 | Move obsolete files to `archive/` (no deletion) | D-G1, D-G4 |
| G4 | Write the new `.gitignore` and `.gitattributes` | D-G1, D-G5 |
| G5 | `git init -b main`; set identity per D-G6; `git status --ignored` and `git check-ignore -v` for every excluded path; show you the staged list | D-G6, D-G7 |
| G6 | Staged-content scan (counts only): seed password = 0, live-JWT-equivalent literals = documented, emails/USNs only from the fictional set, no private IPs except the documented example; `git add --renormalize .` | — |
| G7 | **Show you the exact staged file list again**; commit C1 "Baseline of existing Lab Tracker (sanitised)" only after your OK; tag `baseline-pre-refactor`; commit C2 "Project documentation" | your OK |
| B1–B4 | Backup and verification; read-only catalog/count queries; `schema-comparison.md`; update `er-as-is.puml` if needed | D-B1 (D-B2 optional) |
| R0 | Build the characterisation harness; record the golden master from the original backend | D-T1 |
| R1–R4 | Structural refactor, one commit per step, harness identical after each | — |
| R5–R6 | Domain classes + unit tests; `npm test` script | D-T2 |
| Report | Update this folder with `phase-3-implementation-log.md`: what changed, commands run, actual test output, harness diff results | — |

At the end of Phase 3 the application behaves exactly as today, but it is under version control, backed up, structurally layered, and covered by a golden-master harness plus about 70 domain unit tests. That's the safe base for the Phase 4 security fixes.
