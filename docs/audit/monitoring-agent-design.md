# Student Monitoring Agent — Design

Status: proposed, not implemented. Implements decisions D1–D11 in `final-architecture-decision.md`.

> **Phase 7 status (2026-11-22): implemented** in `agent/` (see `docs/implementation/phase-7-agent.md`). Deviation: file events carry **metadata only** (path, size, SHA-256, binary flag); the content capture described in §3 and §6 was not implemented by decision, and the server refuses a `content` field.

## 1. Form factor

The eight requested responsibilities become **one Node.js process** with eight small modules. Only the student's shell runs as a separate process, a child of the agent. There are no daemons, services or extra processes.

```
agent/
├── package.json                 "engines": {"node": ">=20"}, no dependencies
├── bin/lab-agent.js             CLI entry: parses args, starts Lifecycle
├── src/
│   ├── config.js                reads LAB_BACKEND_URL (root .env, existing), CLI flags, defaults
│   ├── auth.js                  Authentication Module
│   ├── api-client.js            Backend Communication Module
│   ├── session-monitor.js       Session Status Module (heartbeat)
│   ├── lifecycle.js             Connection Lifecycle Module (state machine, orchestrator)
│   ├── event-factory.js         Event Collection Module (envelope, ids, seq, clock offset)
│   ├── event-queue.js           Event Queue & Retry Module (durable spool + delivery loop)
│   ├── command-monitor.js       Command Monitoring Module (tails hook spool, parses, redacts)
│   ├── fs-monitor.js            Filesystem Monitoring Module (scan + watch)
│   ├── redact.js                secret redaction rules
│   └── shell/
│       ├── index.js             adapter selection + child-shell spawn + process-tree kill
│       ├── bash-hook.sh         Bash adapter (Linux, Git Bash, WSL)
│       └── powershell-hook.ps1  PowerShell adapter (5.1 and 7)
└── test/                        node:test suites (built-in runner, no deps)
```

| Module | Responsibility | Talks to |
|---|---|---|
| Authentication | Prompts for login ID and password (masked input), calls `/api/agent/login`, keeps the token in memory only, re-authenticates when the token expires | api-client |
| Session Status | Heartbeat `GET /api/agent/status` every 10 s. Reports `active` / `ending` / `ended` / `revoked` to lifecycle. Measures clock offset | api-client, lifecycle |
| Command Monitoring | Tails the hook spool file, decodes records, de-duplicates by history id, redacts, emits `command.executed` | event-factory |
| Filesystem Monitoring | Scans the workspace, diffs it against persisted state, emits `file.*` events with bounded content | event-factory |
| Event Collection | Builds the envelope (`event_id`, `seq`, timestamps, connection id). Drops events outside the active window | event-queue |
| Event Queue & Retry | Appends to a durable spool *before* any send. Sends batches, removes acknowledged events, retries with exponential backoff and jitter | api-client |
| Backend Communication | `fetch` wrapper: base URL, auth header, timeouts, error classification (retryable / auth / fatal) | backend |
| Connection Lifecycle | State machine, spawning and terminating the shell, reconnection, graceful shutdown and final flush | all |

## 2. Lifecycle state machine

```
(Phase 2 note: WAITING exists only if OD-04 selects wait mode. The default is to exit with a message; see docs/design/diagrams/stm-agent-lifecycle.puml)
START → CONFIG_CHECK → AUTHENTICATING ──(no active lab)──▶ WAITING (poll status, show countdown)
                            │                                    │ lab active
                            ▼                                    ▼
                       MONITORING  ◀──────── reconnect ───── OFFLINE (network lost: keep capturing
          (shell running, monitors on,                           to spool, heartbeat retries)
           queue flushing)                                       │ token expired → AUTHENTICATING
                            │ status=ending (lab end − 2 min)
                            ▼
                         ENDING  (warn student in terminal, flush queue)
                            │ status=ended / student exits shell / Ctrl-C
                            ▼
                         STOPPING (stop monitors, final scan, flush with timeout,
                                   POST /api/agent/logout, kill shell tree)
                            ▼
                          EXIT
```

- **Student closes the shell:** the agent does its final scan and flush, logs out, and exits. The participation stays open for reconnection until the lab ends.
- **Lab ends:** the agent prints a notice, waits up to a configurable grace period (default 15 s), then terminates the shell tree. It uses `taskkill /T /F` on Windows and a process-group SIGHUP/SIGTERM on Linux.
- **Network loss:** capture continues. The queue keeps growing on disk. The agent **never terminates the student's shell because of missed heartbeats** (C1). It keeps running on its last known lab end time and stops capturing at that end time even while offline. On the server the connection becomes *stale* and is only closed after the grace period (§8).

## 3. Event envelope

```json
{
  "event_id": "7b0e…-uuid-v4",       // generated at capture, persisted in spool; idempotency key
  "type": "command.executed",
  "seq": 42,                          // monotonically increasing per connection
  "occurred_at": "2026-11-18T10:15:03.120Z",   // agent clock, corrected by offset
  "agent_clock_raw": "…",             // uncorrected, for forensics
  "data": { … type-specific … }
}
```
The server adds `received_at`, `participation_id` and `connection_id` (from the token, never trusted from the body).

| Type | `data` |
|---|---|
| `command.executed` | `command` (redacted), `cwd` (relative to workspace when inside it), `exit_code`, `shell` (`bash`/`powershell`), `history_id`, `redacted: bool` |
| `file.created` / `file.modified` | `path` (workspace-relative, `/` separators), `size`, `sha256`, `content` (text ≤ 256 KB, else omitted), `truncated`, `binary` |
| `file.deleted` | `path`, `last_sha256` |
| `file.baseline` | same as created; emitted for files already present at first scan (not counted as "created") |
| `agent.started` / `agent.stopped` | `reason`, `platform`, `agent_version` |
| `monitor.gap` | `from`, `to`, `reason` (e.g. watcher error, spool unreadable). Records that monitoring was impaired |

## 4. Reliable delivery and duplicate prevention

1. Capture → `event-factory` → **append to `spool/queue.jsonl` (fsync on batch boundary)** → only then eligible to send.
2. Delivery loop: read up to 100 events / 256 KB → `POST /api/agent/events`.
3. Server inserts with `ON CONFLICT (event_id) DO NOTHING` and returns `{accepted, duplicate, rejected}` id lists.
4. Agent treats accepted + duplicate as acknowledged and advances `spool/ack.offset`. It compacts the spool when more than half is acknowledged.
5. Retryable failures (network, 5xx, 429): exponential backoff from 1 s up to 60 s with jitter. Auth failure (401): re-authenticate, then resend the same events (same `event_id`s). Rejected events (outside the session window, malformed) are moved to `spool/rejected.jsonl` for diagnostics and never retried.
6. Agent restart: the spool is per student + lab occurrence, and leftover unacknowledged events are sent after re-login. The server still binds them to the right participation because each event has an `occurred_at` and belongs to that participation.
7. The persisted file-monitor state (`state/files.json`) prevents spurious re-creation events after a restart.

**Guarantee:** at-least-once transmission with idempotent storage, so no duplicates are stored. Events are lost only if the local spool is destroyed before delivery, for example if the student deletes it (see the tamper limitation).

Local data location: Linux/WSL `~/.lab-agent/`, Windows `%LOCALAPPDATA%\LabAgent\`. These directories are excluded from file monitoring.

## 5. Command capture adapters

### Bash (Linux, Git Bash, WSL) — `bash-hook.sh`, loaded via `bash --rcfile`

```bash
# sketch, not final
[ -f ~/.bashrc ] && . ~/.bashrc          # keep the student's normal environment
HISTCONTROL= ; HISTIGNORE=               # ignorespace/ignoredups would hide commands
__lab_last=""
__lab_hook() {
  local ec=$? id cmd
  id=$(history 1 | sed -E 's/^ *([0-9]+).*/\1/')
  [ "$id" = "$__lab_last" ] && return    # empty Enter repeats previous entry → skip
  __lab_last=$id
  cmd=$(HISTTIMEFORMAT= history 1 | sed -E 's/^ *[0-9]+ +//')
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s%3N)" "$ec" "$id" \
    "$(printf %s "$PWD" | base64 -w0)" "$(printf %s "$cmd" | base64 -w0)" >> "$LAB_CMD_SPOOL"
}
PROMPT_COMMAND="__lab_hook${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
```
- Base64 removes every quoting problem (the Phase 0 defect), and no `python3` or `curl` is needed.
- `date +%s%3N` and `base64 -w0` are GNU coreutils, present on Linux, Git Bash and WSL.

### PowerShell (5.1 / 7) — `powershell-hook.ps1`, loaded via `powershell -NoExit -ExecutionPolicy Bypass -File …`
```powershell
# sketch
$global:__labLast = 0
$global:__labOrigPrompt = $function:prompt
function global:prompt {
  $ok = $?; $ec = $global:LASTEXITCODE
  $h = Get-History -Count 1
  if ($h -and $h.Id -ne $global:__labLast) {
    $global:__labLast = $h.Id
    $rec = @{ t = $h.StartExecutionTime.ToUniversalTime().ToString('o'); ok = $ok; ec = $ec;
              id = $h.Id; cwd = (Get-Location).Path; cmd = $h.CommandLine } | ConvertTo-Json -Compress
    [IO.File]::AppendAllText($env:LAB_CMD_SPOOL, $rec + "`n", [Text.UTF8Encoding]::new($false))
  }
  & $global:__labOrigPrompt
}
```
- `[IO.File]::AppendAllText` with UTF-8 avoids the UTF-16 default of `Out-File`/`>` in Windows PowerShell 5.1.
- `-ExecutionPolicy Bypass` applies to that process only; machine policy is not changed.

### Password and sensitive-input protection
- Hooks record only the **command line from history**. Text typed at interactive prompts (`sudo`, `ssh`, `passwd`, `read -s`, `Read-Host -AsSecureString`, the agent's own login) never enters history, so it is never captured.
- `redact.js` masks secrets *inside command lines* before they are queued: `-p<value>`/`--password[= ]<value>`, `PASSWORD=`, `*_TOKEN=`, `*_SECRET=`, `Authorization:` headers, `user:pass@` in URLs, `-u user:pass`. Redacted events carry `redacted: true`. This is best-effort pattern matching, documented as such.
- The agent never logs the student's password and never writes the token to disk.

### 5.4 Shell-hook monitoring limitations (C2): command capture is NOT complete

| Not captured | Why |
|---|---|
| Commands in any terminal not launched by the agent (other windows, IDE terminals, `cmd.exe`) | Hooks exist only in the agent's child shell |
| Commands executed *inside* scripts, functions, aliases, `source`d files, sub-shells, `xargs`, `make`, `npm run` | The hook sees only the top-level line typed at the prompt |
| Input typed into interactive programs (`python`, `node`, `mysql`, `ssh` remote session, editor shell escapes) | Not shell history of the monitored shell |
| Nested shells started by the student (`bash`, `pwsh`) unless they also load the hook | New shell has no hook |
| Commands after the student unsets `PROMPT_COMMAND`, redefines `prompt`, or clears/edits history | Student controls the shell |
| Commands whose spool record is deleted before the agent reads it | Student controls the local files |
| Command output (stdout/stderr) | Out of scope by design |
| Exact start time in Bash | Bash records the time the prompt returns (≈ end of command). PowerShell provides the real start time |
| Multiple commands on one line (`a; b && c`) | Recorded as one line, not split |

What **is** claimed: every command line that completes and returns to the prompt in the agent-launched shell, while its hook is intact, is recorded once, with best-effort timestamp, working directory and exit status.

## 6. Filesystem monitoring

- **Scope:** exactly one workspace directory. The default keeps the existing convention `<repo>/lab_users/<login_id>/`; it can be overridden with `--workspace`. The agent refuses to monitor `/`, the user's home root, or a drive root.
- **Scan (truth):** every 5 s, plus a debounced scan 500 ms after any `fs.watch` notification. Per file: `stat` (size, mtime). The agent re-hashes (SHA-256) only when size or mtime changed, then diffs against the state map.
- **Excludes:** `.git/`, `node_modules/`, the agent data dir, files over 5 MB (metadata only), and over 10 000 files in total (emit `monitor.gap`). Dot-files *are* included, unlike the current tracker, to avoid an easy hiding place.
- **Content:** text files (no NUL byte in the first 8 KB) up to 256 KB are sent in full; anything larger is truncated with `truncated: true`. The current tracker uses a 200-line head and misses changes below line 200.
- **Editor atomic saves** (write temp → rename) appear as one `modified`, because the scan diffs final states.
- **Platform notes:** recursive `fs.watch` is native on Windows and supported on Linux in Node ≥ 20. If it throws, the agent runs scan-only and emits `monitor.gap{reason:'watch_unavailable'}`. On WSL, Windows-side edits under `/mnt/c` produce no inotify events, but the scan still catches them (slower on 9P). The workspace should therefore live on the Linux filesystem.

## 7. Session boundaries

- No capture before `MONITORING` or after `STOPPING`. Hooks are installed only in the child shell the agent spawns.
- The agent stamps each event and drops locally any event outside `[connection_start, lab_end]`.
- The server independently rejects events whose corrected `occurred_at` falls outside `[connection.login_time − 60 s, lab.end_time + 60 s]`, or that arrive on a closed connection after the grace period. The window of authority stays server-side.

## 8. Reconnection and grace period (C1)

Configurable server settings (proposed defaults, pending confirmation, see OD-02):

| Setting | Default | Meaning |
|---|---|---|
| `HEARTBEAT_INTERVAL_SECONDS` | 10 | Agent status poll interval |
| `HEARTBEAT_STALE_SECONDS` | 30 | No heartbeat for this long → connection state `stale` (dashboard shows "connection lost") |
| `RECONNECT_GRACE_SECONDS` | 300 | Stale for this long → connection closed with `close_reason='heartbeat_timeout'`, `logout_time = last_seen_at` |

Connection states: `active → stale → (active again | closed)`. **Participation is never closed by heartbeat loss.** It stays open until the lab ends.

0. If the agent's heartbeat resumes **within the grace period** with the same token, the same connection returns to `active`. No new row is created, and the gap is recorded (`last_seen_at` history / `monitor.gap` event).
1. `POST /api/agent/login` during an active lab: the server finds or creates `lab_participations(lab_session_id, usn)`, opens a new connection row (`student_lab_sessions`), and closes any previous still-open connection of that student with `close_reason='superseded'`. This removes the Phase 0 `409` lockout.
2. The response contains `participation_id`, `connection_id`, `resumed: true|false`, `lab.end_time` and `server_time`.
3. The agent loads persisted file state and leftover spool for that participation and continues. No `file.created` storm.
4. A second simultaneous agent for the same student closes the first one's connection (`superseded`). The first agent sees `revoked` on its next heartbeat and stops.

## 9. Attendance (server side, configurable; thresholds PENDING CONFIRMATION, C3 / OD-01)

- **Connected time** = sum over connections of `[login_time, COALESCE(logout_time, last_seen_at)]`, clipped to the lab window. Overlaps are merged. Whether stale periods within the grace window count is OD-03.
- Settings: `ATTENDANCE_PRESENT_PERCENT` (proposed 75, **pending**), `ATTENDANCE_LATE_MINUTES` (proposed 10, **pending**).
- **Present:** connected ≥ `ATTENDANCE_PRESENT_PERCENT` of the lab duration. **Late:** present, but first join > start + `ATTENDANCE_LATE_MINUTES`. **Partial:** joined but below the threshold. **Absent:** registered (or enrolled, if enrolment is added) and no participation.
- Computed live while the lab runs. When the lab ends, the result is frozen into `attendance_records` so history doesn't change if rules change later.

## 10. Cross-platform challenges

| Challenge | Affects | Mitigation |
|---|---|---|
| Node.js not installed on the student laptop | all | Prerequisite check in the launcher with a clear message. Optional later: Node SEA single binary |
| Bash scripts don't run natively on Windows | Windows | Separate `start_lab.ps1` (+ `start_lab.cmd` double-click wrapper). Bash path only for Git Bash/WSL |
| PowerShell execution policy blocks scripts | Windows | `-ExecutionPolicy Bypass` on the spawned process only |
| PS 5.1 writes UTF-16 by default | Windows | `[IO.File]::AppendAllText` with UTF-8 |
| Killing a shell plus its children | Windows | `taskkill /PID <pid> /T /F`. Linux: spawn detached in its own process group, `process.kill(-pid)` |
| Git Bash path forms (`/c/Users/…`) vs Windows paths | Git Bash | Agent normalises cwd and paths to workspace-relative POSIX form |
| `fs.watch` recursive gaps; WSL `/mnt/c` | Linux, WSL | Scan as source of truth (§6) |
| CRLF line endings change hashes | Windows | Hash raw bytes. A CRLF-only change is a real modification and is reported as such |
| Windows Defender Firewall blocks inbound 3001 on the teacher laptop | demo | Documented firewall rule (`New-NetFirewallRule … -LocalPort 3001 -Profile Private`). Wi-Fi profile must be *Private* |
| Wi-Fi client isolation (common on campus/public networks) | demo | Pre-demo connectivity check (`/api/health` from the student laptop). Use a phone hotspot as fallback |
| Clock skew between laptops | all | Server returns `server_time`. Agent applies the offset. Server stores `received_at` too |
| WSL agent vs Windows agent confusion | WSL | Document: run the *Linux* agent inside WSL for WSL shells |

## 11. Tests required (agent)

| Area | Test (node:test) |
|---|---|
| Bash hook | Spawn `bash --rcfile hook` with scripted input. Verify one record per command, exact text (quotes, `$`, newlines, unicode), exit code, cwd; empty Enter not duplicated |
| PowerShell hook | Same via `powershell -NoExit -File` with piped commands (Windows CI/manual) |
| Redaction | Table-driven cases for every pattern, plus false-positive checks |
| fs-monitor | Temp dir: create/modify/delete/rename, atomic save, binary, >256 KB, restart with persisted state (no re-create), excluded dirs, scope guard refuses `/` |
| event-queue | Crash between append and ack (kill and restart), so events are resent with the same ids. Backoff timing (fake timers). Compaction. Rejected handling |
| api-client | Error classification against a stub HTTP server (timeouts, 401, 429, 500) |
| lifecycle | Stub backend: no active lab → WAITING; ending → warn; ended → shell killed; network drop → OFFLINE → resume; superseded → stop |
| End-to-end | Real backend + test DB + agent on the same machine. Then the two-laptop manual checklist (roadmap Phase 8) |
