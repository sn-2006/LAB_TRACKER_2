# Phase 7: Student Monitoring Agent and Event Ingestion (implementation log)

Date: 2026-11-22. Scope: the student-side agent (`agent/`, Node.js ≥ 20, no dependencies; Bash and PowerShell) and backend event ingestion (`POST /api/agent/events`). It reuses the Phase 6 login, connection-bound tokens, heartbeat and reconnection unchanged.
Not in this phase: launchers replacing `scripts/start_lab.sh` / `start_lab.ps1`, the teacher timeline view of events, the two-laptop validation.
**The live database `lab_tracker` was not touched.** Only `lab_tracker_test` / `lab_tracker_rehearsal_test` were used. No migration was added or changed: 0007 already provides the event columns. Approved golden files, the frontend, `scripts/`, `db/` and `.env` files are unchanged.

## 1. Commits (after `phase6-complete`)

| Commit | Content |
|---|---|
| `6cef32d` | **Phase 6 defect fixed first**: agent connection `login_time`/`logout_time` (legacy `TIMESTAMP` columns) were stored shifted by the UTC offset (−330 min here), because PostgreSQL ignores the offset of an ISO string written to a `TIMESTAMP` column. Parameters are now cast to `TIMESTAMPTZ`; regression test |
| `d7741d9` | Backend ingestion: `EventIngestionService`, `EventRepository`, envelope schema, route, settings, tests |
| `2da9808` | Agent core: config, API client, login, redaction, event factory, durable queue, delivery worker, heartbeat |
| `b3b78d0` | Agent monitors: filesystem (metadata only), command capture, Bash/PowerShell hooks and adapters |
| `255eac7` | Agent lifecycle state machine and CLI |
| `c5cb1bb` | Agent ↔ backend end-to-end test on the test database |
| (this commit) | Documentation |

## 2. Backend: `POST /api/agent/events`

- Authentication: the Phase 6 student middleware (valid student token + bound connection still open, else `401 REVOKED` with `close_reason`).
- Limits: `EVENT_BATCH_MAX_COUNT` (100) events and `EVENT_BATCH_MAX_BYTES` (512 KB, route-specific JSON parser), else `413 BATCH_TOO_LARGE`.
- Validation per envelope (`src/validation/event-schema.js`): UUID `event_id`, known `type`, `seq`, ISO `occurred_at`, typed `data` with length limits; workspace-relative paths only. Rejection reasons `MALFORMED`, `UNKNOWN_TYPE`, `PATH_OUTSIDE_WORKSPACE`, `PAYLOAD_TOO_LARGE`, `OUT_OF_WINDOW`.
- **File contents are refused**: a `content` field makes a file event `MALFORMED`. `file_snapshots.content` is always `NULL`.
- Identity, participation and connection come from the token only (FR-ED-05). A token whose participation does not match its connection is refused.
- Window: `occurred_at` must lie in [participation first join − 60 s, lab end + 60 s] (`EVENT_WINDOW_TOLERANCE_SECONDS`).
- Storage: `command.executed`, `agent.*`, `monitor.gap` → `activity_logs`; `file.*` → `file_snapshots`. One transaction per batch, `ON CONFLICT (event_id) DO NOTHING`. Ids already stored in either table, and repeats within a batch, are reported as `duplicate`.
- Response: `{ accepted: [id], duplicate: [id], rejected: [{ event_id, reason }] }`. The server log records counts only, never command text.

## 3. Agent (`agent/`)

| Module | Role (design class) |
|---|---|
| `bin/lab-agent.js` | CLI entry |
| `src/config.js` | `AgentConfig`: `--backend`/`LAB_BACKEND_URL`/repo `.env` (that key only), workspace guard (no root, home or data dir) |
| `src/api-client.js` | `ApiClient`: fetch with timeout; errors classified retryable / auth / no_active_lab / fatal; token in memory only |
| `src/auth.js` | `Authenticator`: login ID (OS user default), hidden password, 3 attempts, clock offset |
| `src/session-monitor.js` | `SessionMonitor`: heartbeat every 10 s → active / ending / ended / offline / revoked, clock offset |
| `src/event-factory.js` | `EventFactory`: UUID v4 ids, per-connection `seq`, corrected time, drops events outside [start, lab end] |
| `src/event-queue.js` | `EventQueue`: fsync'ed append-only spool per lab + student, ack log, rejected diagnostics, torn-line recovery, compaction, 0600/0700 |
| `src/delivery-worker.js` | `DeliveryWorker`: batches ≤ 100 / 256 KB, exponential backoff 1–60 s with jitter, Retry-After, stops on 401 keeping events, splits refused batches |
| `src/redact.js` | `Redactor`: ten best-effort rules (options, assignments, PowerShell env/SecureString, Authorization, URL credentials, `-u user:pass`, MySQL `-p`, `sshpass`, token formats) |
| `src/command-monitor.js` | `CommandMonitor`: tails the hook spool, drops repeated history ids, redacts, truncates > 16 384 chars, cwd relative or `<outside workspace>` |
| `src/fs-monitor.js` | `FileSystemMonitor` + `FileStateStore`: scan every 5 s + debounced `fs.watch`; SHA-256 only on change; baseline vs created; persisted state; excludes `.git`, `node_modules`, data dir; no symlinks; > 5 MB metadata only; > 10 000 files → gap |
| `src/shell/index.js` | `ShellAdapterFactory` (Factory Method), `BashShellAdapter` / `PowerShellAdapter` (Adapter), `ShellProcess` (spawn, `taskkill /T /F` or SIGHUP→SIGKILL) |
| `src/shell/bash-hook.sh`, `powershell-hook.ps1` | Prompt hooks writing one record per completed command line |
| `src/lifecycle.js` | `MonitoringAgent`: CONFIG_CHECK → AUTHENTICATING → MONITORING ⇄ OFFLINE → ENDING → STOPPING → EXITED |

Lifecycle behaviour: monitoring notice before capture (FR-SA-06). Network loss → OFFLINE, capture continues, the shell is never closed for missed heartbeats. Recovery → the queue drains. `ending` → one warning. `ended`, lab end reached (also offline), or `401 REVOKED` → STOPPING. STOPPING: final command drain and file scan, `agent.stopped`, flush ≤ 10 s (not when revoked), logout when the student exits, shell terminated after 15 s when the lab ended or the session was revoked. Ctrl-C is left to the student's command; the agent stops on shell exit, SIGTERM/SIGHUP or Ctrl-Break.

## 4. Requirements coverage

| Requirement | Where verified |
|---|---|
| FR-CM-01/02/03/07 one record per line, metadata, exact text, no empty-Enter duplicates | real Bash hook test; real PowerShell hook test (records via `Add-History` + `prompt`); parser tests |
| FR-CM-04 prompt input not captured | real Bash test: text typed at `read -s` absent from the spool |
| FR-CM-05 redaction | 19 masking cases + 14 false-positive cases; end-to-end: `export DB_PASSWORD=***` stored, value absent from the database |
| FR-CM-06 session boundaries | factory drops out-of-window events; server `OUT_OF_WINDOW` |
| FR-FM-01..09 | filesystem tests: baseline, create/modify/delete, touch, atomic save, restart without storm, excludes, symlink, hash and file limits, watch fallback; **no content in any event** |
| FR-ED-01..11 | queue, delivery and ingestion tests; HTTP + PostgreSQL ingestion tests (re-send, in-batch and cross-table duplicates, window, token binding, reconnection) |
| FR-PC-05..12 lifecycle | lifecycle tests against a stub backend: normal end, no lab, bad credentials, unreachable, ending/ended, outage/recovery, revoked + queue recovery on the next run |
| PRIV-02/05/08 | workspace guard; no password or token on disk (asserted); 0600 queue files (POSIX test) |
| End-to-end | real agent + real backend + test database: commands, redaction, baseline, start/stop events, `STUDENT_EXIT`, restart without duplicates |

## 5. Test results (final)

| Suite | Result |
|---|---|
| `backend: npm test` | **350 / 350 pass** (golden sets unchanged) |
| `backend: npm run test:db` | **70 / 70 pass** (incl. 7 ingestion and 1 agent end-to-end tests) |
| `agent: npm test` | **42 pass, 1 skipped** (POSIX file-mode test on Windows), 0 fail; three consecutive runs identical |
| Static/security checks | all pass except S4 for the Phase 5 file `migrations.test.js` (TD-53). Agent: ≤ 400 lines per file, `node --check` on 25 files, no dependencies, only Node built-ins, network only in `api-client`, child processes only in the shell adapter, no content field, token never written to files |

## 6. Deviations and decisions

| # | Decision | Reason |
|---|---|---|
| V7-1 | **No file contents** are sent or stored (design §3/§6 and FR-FM-02 planned text up to 256 KB). File events carry path, size, SHA-256, binary flag | Phase 7 instruction "avoid uploading file contents"; the server refuses a `content` field |
| V7-2 | Event window lower bound = participation first join (FR-ED-06 says connection login) | Otherwise events captured before a reconnection, delivered afterwards (FR-ED-10, design §4.6), would be rejected |
| V7-3 | `agent_clock_raw` is validated but not stored | No column in 0007; the corrected `occurred_at` and `received_at` are stored (FR-ED-07) |
| V7-4 | `cwd` outside the workspace is sent as `<outside workspace>` | OD-18 default (privacy) |
| V7-5 | Agent batches ≤ 256 KB (server allows 512 KB) | Leaves headroom; a refused batch is split, a single refused event is set aside |
| V7-6 | Bash hook: the first prompt only records the history position | Prevents recording lines from the rcfile or the student's history file |
| V7-7 | The shell is a non-detached child; the Linux tree kill is SIGHUP then SIGKILL (not a process-group kill) | An interactive shell must stay in the terminal's foreground process group |
| V7-8 | Agent exits 0 (not 5) when revoked with `close_reason: lab_ended` | It is a normal end |
| V7-9 | Phase 6 timestamp defect fixed in this phase (`6cef32d`) | Found while designing the event window; it shifted connection history by the UTC offset |

## 7. Remaining gaps and limitations

- Launchers (`start_lab.sh` / `start_lab.ps1` wrappers that start the agent) and the two-laptop validation: later phases. The agent is started with `node agent/bin/lab-agent.js`.
- Teacher view of the stored events (timeline): not implemented. Events are in the database only.
- The capture limitations in `agent/README.md` (FR-CM-08) apply. The agent is not tamper-proof.
- PowerShell hook tested by injecting history entries (`Add-History`) and calling `prompt`; an interactive console session is covered by the manual matrix of the validation phase.
- Linux/WSL was not run on this machine. Bash was tested with Bash 5.3 on Windows, and the POSIX permission test is skipped on Windows.
