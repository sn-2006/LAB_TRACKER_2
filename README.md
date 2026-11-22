# Lab Tracker (Lab Monitor Pro)

Lab monitoring for computer-lab sessions on a local network. Each part runs on its own laptop:

- **Teacher laptop:**
  - runs the backend (Node.js/Express, PostgreSQL) and the dashboard (React/Vite);
  - the teacher starts or schedules labs, follows each student's terminal commands and file changes live, and gets attendance and history.
- **Student laptop:** runs a small monitoring agent (Node.js, no extra packages). It logs in, opens a terminal (Bash or PowerShell) in the lab folder, and sends what the student types there and which files change. File contents are never sent.

The project is also an OOAD case study: requirements, UML models, design patterns and the phase-by-phase implementation logs are in `docs/`.

## Features

**Teacher (dashboard)**

- **Login:** bcrypt passwords and signed tokens, with rate limiting.
- **Lab lifecycle:**
  - start a lab now, or schedule one in local time;
  - end a running lab, or cancel a scheduled one;
  - checks reject overlapping labs, labs longer than 480 min and starts in the past.
- **Live monitor:**
  - connected students with *Active* or *Connection lost* status, and a USN/name search;
  - per student, an incremental timeline: commands (with folder, exit status, *redacted* and *truncated* markers), files grouped by path, and monitoring gaps.
- **Attendance:**
  - present / late / partial / absent, from the connected time of each participation (thresholds configurable);
  - provisional while the lab runs, frozen when it ends.
- **History:**
  - past labs with attendance counts;
  - per-lab attendance with each participant's recorded activity;
  - student search, and each student's lab history.

**Student (agent)**

- One command (`scripts/start_lab.sh`, `start_lab.ps1` or `start_lab.cmd`), then the login ID (pre-filled) and the password.
- A monitoring notice is shown before the first prompt: what is recorded and what is not.
- Survives Wi-Fi loss:
  - a durable local queue holds events while offline;
  - reconnection is automatic within 5 minutes;
  - every event has an ID and is stored exactly once.
- Closes the terminal at the lab end, with a warning two minutes before.

Limits of what is captured: `agent/README.md`, `docs/operations/limitations.md`.

## Repository layout

| Path | Content |
|---|---|
| `backend/` | Express API (`server.js` → `src/app.js`): routes → services → repositories, domain classes in `src/domain/`, migrations `migrations/0000–0009`, admin CLIs in `scripts/` |
| `frontend/` | Teacher dashboard (`src/App.jsx`, `src/components/`, pure helpers in `src/lib/`) |
| `agent/` | Student monitoring agent (`bin/lab-agent.js`, `src/`), see `agent/README.md` |
| `scripts/` | Student launchers `start_lab.sh` / `.ps1` / `.cmd`; `legacy/` holds the pre-agent flow (transition only) |
| `db/` | Original schema dump (reference; the schema is managed by `backend/migrations`) |
| `docs/requirements/` | SRS: functional and non-functional requirements, use cases, traceability |
| `docs/design/` | OOAD models, patterns, data design, API specification, PlantUML diagrams |
| `docs/implementation/` | Phase logs (3–8), golden-master change records |
| `docs/operations/` | Two-laptop setup, migration runbook, backup/restore, limitations |
| `docs/testing/` | Manual test matrix, load test results |

## Quick start

Requirements:

- Node.js 20 or newer;
- PostgreSQL 14 or newer on the teacher laptop.

```bash
# Teacher laptop
cd backend && npm ci
cp .env.example .env        # set PG* settings and JWT_SECRET (see the comments in the file)
npm run migrate -- status   # see docs/operations/migration-runbook.md before migrating a live database
npm start                   # prints the LAN address, e.g. http://192.168.1.20:3001

cd ../frontend && npm ci && npm run dev   # dashboard on http://localhost:5173
```

```bash
# Student laptop (Node.js 20+), while a lab is active
scripts/start_lab.sh --backend http://<teacher-ip>:3001                                       # Linux/macOS/WSL/Git Bash
powershell -ExecutionPolicy Bypass -File scripts\start_lab.ps1 --backend http://<teacher-ip>:3001   # Windows
```

The full procedure is in `docs/operations/two-laptop-setup.md`: firewall, accounts, student passwords and troubleshooting. An existing `lab_tracker` database is upgraded only via the runbook (`docs/operations/migration-runbook.md`, steps L1–L9: backup, rehearsal, migrations, password hashing).

## Configuration

- **Backend:** settings live in `backend/.env`. Every setting is described in `backend/.env.example`, including:
  - port and host, database and `JWT_SECRET`;
  - `CORS_ORIGINS`;
  - heartbeat, grace and expiry timings;
  - batch limits, lab limits, attendance thresholds and rate limits.
- **Agent:** its fixed timings are listed in `agent/README.md`.
- **Dashboard:** `VITE_BACKEND_URL` (default `http://localhost:3001`).

## API overview

Full specification: `docs/design/07-api-specification.md`. Errors are `{ error, code, correlation_id }`.

| Area | Endpoints |
|---|---|
| Teacher auth | `POST /api/login`, `GET /api/me`, `GET /api/health` |
| Lab lifecycle | `POST /api/start-lab`, `POST /api/end-lab`, `GET /api/current-lab`, `GET /api/next-lab` |
| Monitoring | `GET /api/active-sessions`, `GET /api/participations/:id/events?after=<cursor>`, `GET /api/active-participants`, `GET /api/participations/:id/connections`, `GET /api/students/:usn/connections` |
| Attendance | `GET /api/attendance` (latest lab), `GET /api/labs/:id/attendance` |
| History | `GET /api/labs`, `GET /api/labs/:id`, `GET /api/students?q=`, `GET /api/students/:usn/history` |
| Agent (student token) | `POST /api/agent/login`, `GET /api/agent/status`, `POST /api/agent/events`, `POST /api/agent/logout` |
| Legacy (disabled by default, loopback only) | `POST /api/start-session`, `/api/end-session`, `/api/log-command`, `/api/log-file` |

## Database

PostgreSQL, managed by the migration runner (`npm run migrate -- status | plan | up | down`, with checksums, an advisory lock and a baseline fingerprint). Main tables:

| Table | Content |
|---|---|
| `teachers`, `students` | Accounts (bcrypt `password_hash`; after migration 0003 a teacher plaintext password is forbidden by a CHECK constraint) |
| `lab_sessions` | Lab definitions |
| `active_lab_sessions` | Lab occurrences: start/end, `created_by`, `ended_at`, `cancelled_at`, `attendance_finalized_at` |
| `lab_participations` | One row per student and lab occurrence |
| `student_lab_sessions` | Connections (agent logins) of a participation, with `last_seen_at` and close reason |
| `activity_logs`, `file_snapshots` | Agent events (commands, agent notes; file metadata), unique `event_id` |
| `attendance_records` | Frozen attendance per lab and student, with the policy used |

ER diagrams: `docs/design/diagrams/er-to-be.puml`. Data design: `docs/design/06-data-design.md`.

## Tests

| Command | What |
|---|---|
| `cd backend && npm test` | Unit, HTTP, security, static and golden-master tests (fake database) |
| `cd backend && npm run test:db` | PostgreSQL integration tests against `lab_tracker_test` (created if missing; names must end in `_test`) |
| `cd backend && npm run test:load` | Load test: 60 simulated agents against `lab_tracker_test` (NFR-PERF-03/04/05) |
| `cd agent && npm test` | Agent, including the real Bash/PowerShell hooks and the launchers where available |
| `cd frontend && npm test` | Dashboard helper functions |

The test databases are reset by the tests. The live `lab_tracker` database is never used by any test. Manual checks (two laptops, platforms, timing) are listed in `docs/testing/manual-test-matrix.md`.

## Documentation

- **Requirements:** `docs/requirements/README.md`.
- **Design (OOAD tasks 1–5):** `docs/design/README.md`. As-built class diagrams:
  - `docs/design/diagrams/cls-backend-phase8-as-built.puml`;
  - `docs/design/diagrams/cls-agent-as-built.puml`;
  - the pattern map in `docs/design/10-pattern-map.md`.
- **Implementation logs:** `docs/implementation/phase-3-*.md` … `phase-8-final.md`.
- **Technical debt:** `docs/audit/technical-debt.md`.
