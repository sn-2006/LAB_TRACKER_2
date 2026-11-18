# 1. Introduction: Problem, Objectives, Scope, Stakeholders

SRS for **LAB_TRACKER2 (Lab Monitor Pro)**, version 1.0 (Phase 1), 2026-11-18.
Basis: Phase 0 audit (`docs/audit/*.md`), ADR-001 with corrections C1–C7 (`docs/audit/final-architecture-decision.md`), the original project functionality (code and README), and the approved student workflow.

## 1.1 Conventions

**Requirement status tags** (used in every requirements file):

| Tag | Meaning |
|---|---|
| **[E]** | Existing functionality that works (Phase 0 evidence); retain it |
| **[E\*]** | Existing functionality that is partial or defective; to be corrected |
| **[N]** | New functionality introduced by the approved architecture |

**Priority (MoSCoW):** **M** Must · **S** Should · **C** Could. *Won't* items are listed under exclusions.

**Source codes:**

| Code | Source |
|---|---|
| ORIG | Original project functionality: `backend/server.js`, `frontend/src/App.jsx`, `scripts/*.sh`, `db/schema.sql` |
| RDM | Original project intent stated in `README.md` (features not yet built) |
| AUD | Phase 0 audit finding (IDs such as TD-xx, S-x, B-x) |
| ADR | ADR-001 decisions D1–D14 |
| COR | Approval corrections C1–C7 |
| WF | Approved student workflow steps 1–13 (architecture approval) |
| RS | Approved reliability & security list (architecture approval §7) |

## 1.2 Problem statement

Teachers running programming laboratory sessions need to know which students are taking part, and what those students are doing in their terminals and lab files during the session.

The existing LAB_TRACKER2 offers this over the local network. A teacher dashboard (React) and backend (Express + PostgreSQL) run on the teacher's laptop, and a Bash script runs on the student's laptop. The Phase 0 audit found that the existing system:

- does not track files on Linux or Windows student machines (macOS-only commands);
- records commands inaccurately (extra quotes, no timestamps, no working directory or exit status) and loses them silently when the network fails;
- identifies students only by their operating-system username, with no authentication;
- cannot close a student's shell when the lab ends, does not expire sessions on the server, and locks a student out after a crash (`409 Session already active`);
- stores monitoring data in flat files that are unprotected (path traversal) and have no history;
- computes attendance from a time-overlap heuristic, with no absent, late or partial status;
- uses plaintext teacher passwords and a hard-coded token secret;
- has no automated tests and keeps all backend and frontend logic in single files.

## 1.3 Objectives

| ID | Objective | Measured by |
|---|---|---|
| OBJ-1 | Reliable, cross-platform capture of command-line and workspace-file activity of authenticated students during an active lab | NFR-REL-01..04, CP requirements, two-laptop test matrix |
| OBJ-2 | Accurate, explainable attendance based on recorded participation and connections | FR-AT-* |
| OBJ-3 | Secure authentication and authorisation for teachers and students; closure of the audited vulnerabilities | SEC-* |
| OBJ-4 | Durable, queryable storage of monitoring events in PostgreSQL, with history | FR-ED-08, FR-HI-* |
| OBJ-5 | Preserve the existing stack, dashboard and session functionality while restructuring the code for maintainability and testability | NFR-COMP-*, NFR-MAIN-* |
| OBJ-6 | Be honest about limits: no claim of tamper-proof monitoring, complete command capture or complete filesystem auditing | CON-07..CON-09, `07-cross-platform.md` §7.4 |

## 1.4 Scope

**In scope**
1. Teacher authentication and teacher dashboard (existing, improved).
2. Lab occurrence management: start now, schedule, cancel, end, time-driven activation and expiry (existing, corrected).
3. Student Monitoring Agent (new) launched by the existing launcher (`start_lab.sh`) and a new Windows launcher.
4. Student authentication, participation and connection tracking, heartbeat, reconnection with grace period, server-side expiry (new).
5. Command-line capture through shell hooks for Bash and PowerShell (new; replaces the defective DEBUG-trap capture).
6. Workspace file monitoring: create, modify, delete, with bounded content capture (replaces the defective tracker).
7. Reliable event delivery and idempotent storage in PostgreSQL (new).
8. Attendance computation and teacher views: present, late, partial, absent (new / corrected).
9. Lab history, student-wise history and student search (stated in the original README; not yet built).
10. Administration: database migrations, credential provisioning, configuration validation (new).
11. Controlled retirement of the legacy student endpoints (C4).

**Exclusions (Won't)**

| # | Excluded | Reason |
|---|---|---|
| X-1 | Telnet access, `welcome.py`, server-side student shells | ADR-001 |
| X-2 | Student dashboard or any student-facing web UI | Approved workflow |
| X-3 | Manual exercise logging, workstation fault reporting | Explicit instruction |
| X-4 | Capture of command output, keystrokes, screen, clipboard, network traffic, or processes outside the monitored shell | Scope and privacy (RS) |
| X-5 | Monitoring outside the configured workspace directory | RS "approved monitoring scope" |
| X-6 | Tamper-proof monitoring / anti-cheating enforcement | Agent is student-controlled (ADR §5) |
| X-7 | Multi-teacher deployment, cloud hosting, role-based admin panel, plagiarism detection, AI analytics, screen monitoring | README "Future Enhancements", not approved |
| X-8 | Real-time push (WebSocket/SSE) to the dashboard | Optional only (ADR D6). Polling retained |
| X-9 | HTTPS/TLS on the LAN | Optional hardening (ADR §5). Plain HTTP documented |
| X-10 | Student self-registration or password self-service | Not in project or approvals |
| X-11 | macOS and `cmd.exe` as supported student platforms | ADR §4 |

## 1.5 Stakeholders

| Stakeholder | Interest |
|---|---|
| Teacher / lab instructor | Run labs, see live activity, obtain attendance and history |
| Student | Join labs easily; have only lab activity monitored; keep passwords private |
| System administrator / lab operator (often the teacher in the demo) | Install, configure, migrate the database, provision credentials, run the two-laptop setup |
| Faculty evaluators (OOAD course) | Requirements, UML models and design quality; traceability |
| Development team | Clear, testable requirements; safe incremental change of the existing code |

## 1.6 Actors (for use-case modelling)

| Actor | Type | Description | Interacts through |
|---|---|---|---|
| **Teacher** | Primary, human | Authenticated instructor managing lab occurrences and viewing monitoring data | Teacher dashboard (browser) |
| **Student** | Primary, human | Registered student who joins a lab and works in the monitored shell and workspace | Launcher + Monitoring Agent (terminal) |
| **Administrator** | Primary, human | Operator who configures the system, runs migrations and provisions credentials | Admin CLI scripts, configuration files |
| **System Clock** | Secondary, time actor | Triggers time-driven behaviour: lab activation and expiry, stale/grace transitions, attendance freezing | Backend scheduler (expiry service) |

The **Monitoring Agent**, **Backend** and **Dashboard** are parts of the system, not actors. The student's shell and filesystem are part of the student machine environment that the agent observes.

## 1.7 Definitions

| Term | Definition |
|---|---|
| Lab definition | A named laboratory (`lab_sessions` table), e.g. "OS Lab" |
| Lab occurrence | A scheduled or running instance of a lab with start and end time (`active_lab_sessions` table) |
| Participation | One student's attendance record for one lab occurrence (new `lab_participations`) |
| Connection | One continuous agent login within a participation (`student_lab_sessions` rows) |
| Heartbeat | Periodic agent → backend status request that updates `last_seen_at` |
| Stale | Connection state after missed heartbeats, before the grace period expires |
| Grace period | `RECONNECT_GRACE_SECONDS`: time a stale connection may resume before it is closed |
| Workspace | The single directory whose files the agent monitors |
| Event | A recorded monitoring fact (command executed, file created/modified/deleted/baseline, agent lifecycle, monitoring gap) |
| Spool / local queue | Agent's on-disk store of captured, not-yet-acknowledged events |
| Legacy endpoints | `/api/start-session`, `/api/end-session`, `/api/log-command`, `/api/log-file` |
