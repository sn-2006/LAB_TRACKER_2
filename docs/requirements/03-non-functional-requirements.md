# 3. Non-Functional Requirements

Every NFR has a measurable acceptance criterion. The reference environment, unless stated otherwise, is: teacher laptop and one or more student laptops on the same Wi-Fi network, normal (non-congested) conditions, and the provisional load target (**up to 60 concurrent students, 1–2 dashboards**, pending OD-08).

Verification: **AT** automated test (tooling pending C6 where a DB or extra dependency is needed) · **MT** manual test, recorded in the two-laptop matrix · **LT** load test script · **RV** review/inspection.

## 3.1 Performance (NFR-PERF)

| ID | Requirement | Acceptance criterion | Verify |
|---|---|---|---|
| NFR-PERF-01 | Command events appear on the dashboard quickly | p95 time from command completion to visibility in the open student view ≤ **10 s** (40 timed samples) | MT |
| NFR-PERF-02 | File events appear on the dashboard quickly | p95 time from file save to visibility ≤ **15 s** (40 samples) | MT |
| NFR-PERF-03 | Event ingestion is fast | `POST /api/agent/events` with 100 events: p95 ≤ **500 ms** at 60 simulated agents, each sending 1 batch / 2 s | LT |
| NFR-PERF-04 | Heartbeat is lightweight | `GET /api/agent/status` p95 ≤ **100 ms** at 60 agents / 10 s | LT |
| NFR-PERF-05 | Dashboard polling cost does not grow with history | Steady-state incremental poll response ≤ **50 KB** when no new events exist, regardless of stored event count (tested with 100 000 stored events) | AT/LT |
| NFR-PERF-06 | Agent overhead is small | Workspace ≤ 1 000 files / 50 MB: agent average CPU ≤ **5 %** of one core over 10 min; resident memory ≤ **150 MB** | MT |
| NFR-PERF-07 | The shell hook does not slow the shell | Median added prompt latency ≤ **50 ms** (Bash) and ≤ **100 ms** (PowerShell) over 100 commands | MT |
| NFR-PERF-08 | The backend never blocks on file I/O | No synchronous filesystem calls (`*Sync`) in request handlers for monitoring data | RV (grep) |

## 3.2 Reliability (NFR-REL)

| ID | Requirement | Acceptance criterion | Verify |
|---|---|---|---|
| NFR-REL-01 | No loss during network outage | Disconnect Wi-Fi for 30 min, generate 500 command + file events, reconnect: stored events = generated events (100 %), within 2 min of reconnection. Local queue capacity ≥ 50 MB | MT |
| NFR-REL-02 | No duplicate storage | Replay every batch 3× (forced ack loss): stored count = unique event IDs | AT |
| NFR-REL-03 | Agent crash recovery | `kill -9` / Task Manager end-task during an active lab, relaunch: all events captured before the kill and not yet acknowledged are delivered; **0** spurious `file.created` for unchanged files; same participation ID | MT/AT |
| NFR-REL-04 | Brief disconnection does not hurt the student | A heartbeat gap shorter than `RECONNECT_GRACE_SECONDS` produces no new connection row and no change in attendance classification | AT |
| NFR-REL-05 | Survives backend restart | Restarting the backend during a lab loses no stored data. Agents resume delivery without student action within `RETRY_MAX_SECONDS` + 10 s | MT |
| NFR-REL-06 | Database hiccups don't crash the server | A transient database disconnect does not terminate the backend process. Requests fail with 503 and succeed again within 30 s of DB recovery | MT |
| NFR-REL-07 | Timely expiry | Connection status in the dashboard is correct within `HEARTBEAT_STALE_SECONDS` + reaper interval (≤ 30 s). An ended occurrence has 0 open connections within 30 s of its end | AT |
| NFR-REL-08 | Atomic participation creation | 20 concurrent logins of the same student produce exactly 1 participation and at most 1 open connection | AT |

## 3.3 Usability (NFR-USE)

| ID | Requirement | Acceptance criterion | Verify |
|---|---|---|---|
| NFR-USE-01 | Simple student start | One command plus at most 2 inputs (login ID, which may be prefilled, and password) to reach the monitored shell | MT |
| NFR-USE-02 | Actionable errors | Each agent/launcher error (no Node, server unreachable, bad credentials, no active lab, workspace refused, superseded) prints the cause and a corrective action. Checklist covers all 6 cases | MT |
| NFR-USE-03 | Teacher workflow unchanged | Start-now, schedule, end and cancel need no more interactions than today (≤ 3 clicks/inputs each, excluding typing values) | MT |
| NFR-USE-04 | No visual regression | Login screen and dashboard layout/theme match the existing UI in side-by-side screenshots, except for added elements | RV |
| NFR-USE-05 | Transparent monitoring | The monitoring notice (FR-SA-06) appears before the first prompt in 100 % of sessions | MT |

## 3.4 Maintainability (NFR-MAIN)

| ID | Requirement | Acceptance criterion | Verify |
|---|---|---|---|
| NFR-MAIN-01 | Layered backend | No SQL in route modules; no `req`/`res` objects in service or repository modules | RV (grep) |
| NFR-MAIN-02 | Small modules | No new or refactored source file > 400 lines | RV |
| NFR-MAIN-03 | Automated tests | Every **M** functional requirement marked AT in the traceability matrix has ≥ 1 automated test. Line coverage ≥ 70 % for backend services and agent modules (built-in `node --test` coverage). Tooling that needs approval waits for C6 | AT |
| NFR-MAIN-04 | Documented configuration | 100 % of parameters in `02-functional-requirements.md` §2.13 appear in `.env.example` files with default and description | RV |
| NFR-MAIN-05 | Schema changes only via migrations | No DDL outside `backend/migrations/` after the baseline | RV |
| NFR-MAIN-06 | Language | Agent and new backend code in plain JavaScript (CommonJS); no build step required to run backend or agent | RV |
| NFR-MAIN-07 | Minimal agent footprint | The agent has zero third-party runtime dependencies | RV (`package.json`) |

## 3.5 Compatibility (NFR-COMP)

| ID | Requirement | Acceptance criterion | Verify |
|---|---|---|---|
| NFR-COMP-01 | Existing dashboard contracts kept | Response fields of `/api/login`, `/api/me`, `/api/current-lab`, `/api/next-lab`, `/api/start-lab`, `/api/end-lab`, `/api/active-sessions`, `/api/attendance` are a superset of today's fields | AT (snapshot) |
| NFR-COMP-02 | Existing data preserved | After all core migrations, row counts of all pre-existing tables are unchanged, except rows corrected by the approved cleanup tool (FR-AD-07) | AT/MT |
| NFR-COMP-03 | Stack retained | Express 4.x, `pg` 8.x, PostgreSQL, React 18.x, Vite 5.x remain the platform | RV |

## 3.6 Security, privacy and portability

Specified in `06-security-privacy.md` (SEC-*, PRIV-*) and `07-cross-platform.md` (CP-*). They carry the same weight as the NFRs above.
