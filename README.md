# Lab Tracker (Lab Monitor Pro)

LAN‑based laboratory management and monitoring system for computer‑science departments. It supports multi‑laboratory operations across a local network with three distinct roles:

- **Teacher** – Runs the backend (Node.js 20, Express, PostgreSQL) and web dashboard. Starts and ends lab sessions, monitors student activity, and views attendance.
- **Lab Assistant** – Assigned to a specific laboratory. Monitors workstation connectivity, lab health, and session attendance for their lab.
- **Student** – Runs a lightweight monitoring agent that logs terminal activity and file changes during a session.

## Overview
The application provides:
- Real‑time monitoring of student terminals (active, stale, disconnected).
- Session lifecycle management (Start Now, Schedule, End Session).
- Attendance calculations based on connection time.
- Teacher‑specific history view (each teacher sees only their own sessions).
- Lab Assistant dashboards limited to their assigned laboratory.

## Features
### Teacher Dashboard
- Authentication with bcrypt and JWT.
- Select laboratory and subject, start a session immediately or schedule it.
- End active sessions.
- Live monitor showing all concurrent sessions across laboratories.
- History tab displaying only the logged‑in teacher’s sessions.

### Lab Assistant Dashboard
- View laboratory health telemetry.
- Monitor student connections for the assigned lab.
- Access attendance reports for completed sessions.

### Student Agent
- Zero‑dependency launch scripts for Windows, macOS/Linux.
- Automatic reconnection handling.
- Secure logging – file contents are never transmitted.

## Technology Stack
- **Backend:** Node.js 20, Express, PostgreSQL 14, JWT, bcrypt.
- **Frontend:** React 18, Vite.
- **Agent:** Node.js scripts.
- **Testing:** Jest for unit and integration tests, PostgreSQL test database.

## Repository Layout
| Path | Content |
|---|---|
| `backend/` | Express REST API, services, repositories, migrations. |
| `frontend/` | React SPA – dashboards and UI components. |
| `agent/` | Student monitoring agent scripts. |
| `docs/` | Requirements, design diagrams, implementation notes, and runbooks. |
| `backend/scripts/` | Administrative CLI tools (lab‑assistant management, database maintenance, etc.). These scripts are intended for local administration and are **not** part of the public API. |

## Quick Start
### Prerequisites
- Node.js 20+
- PostgreSQL 14+
- Git

### Backend
```bash
cd backend
npm ci               # installs exact versions from package-lock.json
cp .env.example .env   # configure DB connection and JWT secret
npm run migrate -- status   # verify migrations
npm start                 # server runs on http://<host>:3001
```
### Frontend
```bash
cd frontend
npm ci               # installs exact versions from package-lock.json
npm run dev          # dashboard available at http://localhost:5173
```
### Student Agent
```bash
# Linux/macOS/WSL
scripts/start_lab.sh --backend http://<teacher-ip>:3001
# Windows PowerShell
powershell -ExecutionPolicy Bypass -File scripts\start_lab.ps1 --backend http://<teacher-ip>:3001
```
### Administration (Lab Assistants)
```bash
npm run manage-lab-assistant -- list --database lab_tracker
npm run manage-lab-assistant -- create --login-id asst1 --name "Assistant One" --lab-id 1 --database lab_tracker
npm run set-password -- --role lab_assistant --login-id asst1 --database lab_tracker
```

## API Overview
Full specification: `docs/design/07-api-specification.md`.

Key endpoints include:
- `POST /api/login` – Teacher authentication.
- `POST /api/assistant/login` – Lab Assistant authentication.
- `POST /api/start-lab` / `POST /api/end-lab` – Session lifecycle.
- `GET /api/laboratories`, `GET /api/subjects` – Catalogues.
- `GET /api/active-sessions` – Live monitor data.
- `GET /api/labs/:id/attendance` – Attendance reports.

## Database Architecture
Migrations manage the schema (`backend/migrations`). Main tables: `teachers`, `lab_assistants`, `laboratories`, `subjects`, `lab_sessions`, `lab_participations`, `activity_logs`, `attendance_records`.

## Testing
```bash
# Backend unit and integration tests (requires a PostgreSQL test database)
cd backend && npm test
# Frontend component tests
cd frontend && npm test
```
> **Note:** Backend tests that involve the database will fail if a test database is not available or properly configured (e.g., connection permission errors). Ensure `LAB_TRACKER_TEST_DATABASE` is set and the database is reachable before running these tests.

## License
MIT License – see `LICENSE` file.
