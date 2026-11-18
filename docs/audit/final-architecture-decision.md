# Final Architecture Decision (ADR-001)

Status: **Approved with corrections** (2026-11-18). Corrections C1–C7 are listed in §7.
Supersedes: the "Telnet / welcome.py / server-side shell" options in the Phase 0 audit.

## 1. Context

Phase 0 (see `implementation-status.md`) found that the core flow works on macOS, but:
- file tracking does not work on Linux/Windows (`file -I`, `md5`),
- commands are captured with defects (quotes, no timestamps, bypassable),
- student identity is `whoami` with no authentication,
- monitoring data is kept in flat files, and sessions never expire server-side,
- the backend and frontend are monoliths without tests.

## 2. Decision

Keep the **existing LAN client/server architecture** and add a **modular Student Monitoring Agent** on the student laptop.

```
 LAPTOP 1 — TEACHER / SERVER                         LAPTOP 2 — STUDENT / CLIENT
┌─────────────────────────────────┐   same Wi-Fi   ┌──────────────────────────────────────┐
│ React/Vite dashboard (existing) │                │ start_lab.sh / start_lab.ps1 launcher│
│        │ HTTP + JWT (teacher)   │                │        │                             │
│        ▼                        │   HTTP + JWT   │        ▼                             │
│ Express backend (existing,      │◀──(student)────│ Monitoring Agent (Node.js, new)      │
│   modularised)                  │  events batch, │   ├─ owns the student shell (child)  │
│   ├─ legacy student API         │  heartbeat     │   ├─ shell hook → local spool file   │
│   ├─ agent API (new)            │                │   ├─ workspace file monitor          │
│   └─ expiry/attendance service  │                │   └─ durable queue + retry           │
│        ▼                        │                └──────────────────────────────────────┘
│ PostgreSQL (existing, migrated) │
└─────────────────────────────────┘
```

There is no student dashboard, no Telnet, no `welcome.py`, no manual exercise logging and no workstation fault reporting.

## 3. Key decisions

| ID | Decision | Rationale | Rejected alternatives |
|---|---|---|---|
| D1 | **The agent is written in Node.js (≥ 20 LTS), with zero npm dependencies** | One codebase for Linux and Windows. Node is already the project's stack. Built-in `fetch`, `crypto.randomUUID`, `fs.watch`, `child_process` and `readline` cover all needs. Copying a dependency-free folder to a student laptop is trivial | Bash-only (doesn't run natively on Windows). Bash + PowerShell duplicates (two full implementations). Python (Windows `python3` is often the Store stub, as on the audit machine) |
| D2 | **The agent launches and owns the student's shell as a child process** | Fixes the Phase 0 defect where the session-end signal can't close the shell. Gives the agent a clear lifecycle | Keep the wrapper-script plus background poller (cannot reliably terminate the shell) |
| D3 | **Shell hooks only append records to a local spool file; the agent does all networking** | Removes `curl`/`python3` from every keystroke. A record survives network loss. The hooks stay tiny for each platform | Hooks call the backend directly (the current design: lossy, slow, quoting bugs) |
| D4 | **Commands are captured once per prompt (Bash `PROMPT_COMMAND` + `history 1`; PowerShell `prompt` + `Get-History`)** instead of a `DEBUG` trap | One record per command line typed, not per simple command. Includes exit status and cwd. Never sees stdin, so passwords typed at `sudo`/`ssh`/`read -s` prompts are not captured | `DEBUG` trap (splits pipelines, fires on internals). `script(1)`/keystroke capture (captures passwords) |
| D5 | **Filesystem monitoring = periodic hash-based reconciliation scan (source of truth) + `fs.watch` as a low-latency trigger** | A scan is portable and verifiable, and catches events that watchers drop. The watcher just shortens latency. Persisted local state prevents re-emitting "created" after a restart | Watcher-only (drops events, editor atomic-save noise). chokidar (dependency; kept as fallback if testing shows problems) |
| D6 | **HTTP only.** Batched `POST` for events and a periodic `GET` heartbeat/status for session state | Satisfies "no unnecessary technologies". Heartbeat doubles as presence for attendance and expiry. Dashboard polling stays | WebSockets for the agent (adds reconnection complexity, no gain at 10 s granularity). WS/SSE for the dashboard is optional (Phase 9) |
| D7 | **Reliable delivery: durable local queue (JSONL spool), at-least-once send, server-side idempotency on agent-generated `event_id` (UUID)** | At-least-once delivery plus idempotent insert gives no loss and no duplicate storage | Exactly-once protocols (unnecessary) |
| D8 | **Student authentication: login ID + password (bcrypt hash in `students`)** exchanged for a short-lived **student JWT** bound to a *connection* | Replaces `whoami` trust. The token gives every event a session association. A teacher-set initial password keeps it simple | Device certificates, SSO (too heavy for the demo) |
| D9 | **Participation model:** one *participation* row per (student, lab occurrence) and many *connection* rows (existing `student_lab_sessions`) | Reconnection resumes the same participation, so there are no more `409` lockouts. Attendance becomes a computation over connections | Overloading `student_lab_sessions` alone (cannot express "same attendance, several connections") |
| D10 | **Session expiry is server-authoritative, with a configurable reconnection grace period (C1).** Missed heartbeats mark a connection *stale*. It is closed only after `RECONNECT_GRACE_SECONDS`. A participation is **never** terminated by missed heartbeats, only by the lab ending. The server rejects events outside session boundaries | The client can't be trusted. This fixes ghost "Active" students without penalising brief Wi-Fi drops | Immediate close on a missed heartbeat (rejected by C1). Client-side 1-hour failsafe (current) |
| D11 | **Monitoring events are stored in PostgreSQL** by reusing `activity_logs` (commands) and `file_snapshots` (file events), extended with `event_id`, `event_type` and time columns. Flat files in `sessions/` are kept read-only for legacy sessions | The tables already exist and were intended for this. This adds integrity, history and incremental queries, and removes the path-traversal surface | A new single `monitoring_events` table (cleaner, but a bigger change to the existing schema) |
| D12 | **The backend is refactored incrementally** (routes → services → repositories) behind characterisation tests. **Legacy endpoints are preserved** behind a feature flag until the agent is proven | Approved constraint: extend, don't rewrite | Big-bang rewrite |
| D13 | **Language: plain JavaScript (CommonJS)** for the agent (**approved, C5**) and for new backend code (consistent with the existing backend). JSDoc annotations are allowed | No build step. Matches the existing code | TypeScript (not adopted) |
| D14 | **Legacy student endpoints are disabled by default** (`LEGACY_STUDENT_API=false`) with a staged removal plan (C4, see `existing-vs-proposed-architecture.md` §6) | They are unauthenticated and contain the path-traversal defect | Leaving them enabled during migration |

## 4. Supported platforms (target)

| Student environment | Command capture | File monitoring | Support level |
|---|---|---|---|
| Linux, Bash | Bash adapter | Node scan + `fs.watch` | **Primary** |
| Windows 10/11, Windows PowerShell 5.1 or PowerShell 7 | PowerShell adapter | Node scan + `fs.watch` | **Primary** |
| Windows, Git Bash | Bash adapter (GNU coreutils present) | Node (Windows) | Secondary |
| Windows, WSL 2 | Bash adapter with the agent running *inside* WSL (Linux Node) | Node inside WSL on the Linux filesystem | Secondary; workspace must be on the WSL filesystem, not `/mnt/c` |
| Windows `cmd.exe` | — | — | **Not supported** (no prompt hook) |
| macOS | Bash/zsh not targeted | likely works | Not targeted, not tested |

**Recommended two-laptop demo:** teacher on Windows or Linux; student on **Windows + PowerShell** *and* on **Linux/WSL + Bash** to show both adapters.

## 5. Explicit limitations (to be repeated in the user-facing README)

1. **The agent is not tamper-proof.** It runs under the student's own account. A student can kill it, edit it, use another terminal/editor/IDE, unset the hook, or work outside the workspace. The system records *activity performed through the monitored shell and inside the monitored workspace*. It does not prove what the student did on the laptop.
2. **This is not a complete filesystem audit.** Only the configured workspace is monitored. Changes are detected at scan granularity (default 5 s), so intermediate versions between scans may be missed. Binary files and files above the size limit are recorded as metadata only.
3. **Command capture is not complete (C2).** Shell hooks record only command lines entered at the prompt of the agent-launched shell. They do **not** capture: commands in other terminals, IDE terminals or GUI programs; commands run *inside* scripts, functions, aliases or sub-shells (only the top-level line is recorded); commands typed into interactive programs (`python`, `mysql`, `vim :!…`); commands run after the student disables the hook; or command output. See `monitoring-agent-design.md` §5.4.
4. **Client timestamps can be skewed.** The server stores both the agent time and the server receive time, and corrects using the clock offset measured at login.
5. **LAN traffic is plain HTTP.** Credentials and events can be sniffed on the Wi-Fi network. This is acceptable for a lab demo; HTTPS with a self-signed certificate is optional hardening (Phase 9).

## 6. Decision status

| # | Decision | Status |
|---|---|---|
| 1 | Language | **Resolved:** plain JavaScript (C5) |
| 2 | Node.js 20+ on student laptops | **Resolved:** documented prerequisite (C5) |
| 3 | Attendance thresholds (75 % presence, 10-min late) | **Pending confirmation:** configurable (C3); tracked as OD-01 in `docs/requirements/09-open-decisions.md` |
| 4 | Student initial passwords via admin script | Proposed; tracked as OD-12 |
| 5 | Safe Git file list | **Pending review:** no Git until approved (C7) |
| 6 | Test DB + testing dependencies | **Deferred:** not to be created/added yet (C6) |

## 7. Corrections applied at approval (2026-11-18)

| ID | Correction | Where reflected |
|---|---|---|
| C1 | Configurable reconnection grace period; a missed heartbeat must not end participation | D10; agent design §2, §8; roadmap CH-4.5 |
| C2 | Document shell-hook limitations; no claim of complete command capture | §5 item 3; agent design §5.4 |
| C3 | Attendance thresholds configurable; 75 % / 10 min pending confirmation | agent design §9; requirements OD-01 |
| C4 | Old student endpoints disabled by default, with a removal plan | D14; existing-vs-proposed §6; roadmap |
| C5 | Plain JavaScript agent; Node.js 20+ documented prerequisite | D1, D13 |
| C6 | No test DB or testing dependencies yet | roadmap CH-1.3 → deferred |
| C7 | No Git init/commit until the safe file list is approved | roadmap §2 |
