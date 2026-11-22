# Lab Tracker student monitoring agent

A small Node.js program (Node 20 or newer, no extra packages) that the student starts on their laptop during a lab session. It logs in to the teacher laptop, opens a terminal (Bash or PowerShell) in the lab folder, and records what the teacher needs to follow the lab.

## Start

Use the launcher for your system (it checks for Node.js 20+ and opens the matching shell):

```bash
# Linux, macOS, WSL, Git Bash
scripts/start_lab.sh --backend http://<teacher-laptop-ip>:3001
```

```powershell
# Windows (or double-click scriptsstart_lab.cmd)
powershell -ExecutionPolicy Bypass -File scriptsstart_lab.ps1 --backend http://<teacher-laptop-ip>:3001
```

Or run the agent directly: `node agent/bin/lab-agent.js --backend http://<teacher-laptop-ip>:3001`. The launchers pass every option through. Instead of `--backend`, the URL can be set once as `LAB_BACKEND_URL=http://<teacher-laptop-ip>:3001` in the environment or in the repository `.env` (`export`, quotes and `# comments` are accepted). The old `scripts/start_lab.sh` flow is kept as `scripts/legacy/start_lab_legacy.sh` for the transition only; it needs the backend started with `LEGACY_STUDENT_API=true`.

The agent asks for the login ID (your OS user name is offered) and the password (not shown while typing). If no lab session is active, it says when the next one starts and exits. Type `exit` in the opened terminal to leave the lab.

| Option | Meaning |
|---|---|
| `--backend <url>` | Teacher laptop (default: `LAB_BACKEND_URL`, then the repository `.env`, then `http://localhost:3001`) |
| `--login-id <id>` | Login ID offered at the prompt |
| `--workspace <dir>` | Folder whose files are monitored (default `./lab_users/<login-id>`) |
| `--shell bash\|powershell` | Default: PowerShell on Windows, Bash elsewhere (Linux, Git Bash, WSL) |
| `--data-dir <dir>` | Local queue and state (default `~/.lab-agent`, Windows `%LOCALAPPDATA%\LabAgent`) |

Exit codes: 0 normal end, 1 configuration, 2 teacher laptop not reachable, 3 no active lab, 4 login failed, 5 session revoked (for example after logging in on another computer).

## What is recorded

- **Commands** typed in the terminal the agent opened: the command line exactly as typed, its time, the folder (relative to the workspace, or `<outside workspace>`), the exit status, the shell and the history number. Secrets inside command lines (`--password=…`, `PASSWORD=…`, `-p…` for MySQL, `Authorization:` headers, `user:pass@` in URLs, known token formats) are masked as `***` and the command is marked as redacted. This is **best-effort** pattern matching.
- **Files** in the workspace: created, modified and deleted files with their path, size, SHA-256 fingerprint and whether they are binary. **File contents are not sent.** `.git/`, `node_modules/` and the agent's own data folder are ignored; hidden files are included. Symbolic links are not followed.
- **Agent events**: start, stop, and "monitoring gap" notes (for example when file watching is unavailable).

## What is not recorded

- Command output, and anything typed at a program's prompt (passwords for `sudo`, `ssh`, `passwd`, `read -s`, `Read-Host`), including the agent's own login password.
- Other windows, terminals, editors or programs.
- See the limitations below.

## Limitations (command capture is not complete)

Commands are recorded through a prompt hook in the agent-launched shell (`src/shell/bash-hook.sh`, `src/shell/powershell-hook.ps1`). The following are **not** captured:

| Not captured | Why |
|---|---|
| Commands in terminals not opened by the agent (other windows, IDE terminals, `cmd.exe`) | The hook exists only in the agent's shell |
| Commands run inside scripts, functions, aliases, sourced files, sub-shells, `make`, `npm run` | Only the top-level line typed at the prompt is seen |
| Input to interactive programs (`python`, `node`, `mysql`, an `ssh` session, editors) | Not part of the monitored shell's history |
| Nested shells started by the student (`bash`, `pwsh`) | They do not load the hook |
| Commands after the hook is removed, history is disabled or edited | The student controls the shell |
| Exact start time in Bash | Bash gives the time the prompt returns (end of the command); PowerShell gives the start time |
| Several commands on one line (`a; b && c`) | Recorded as one line |

Files: changes are detected by a scan every 5 seconds (plus file-system notifications where available). Only the final state is seen: several saves between two scans appear as one change. Files over 5 MB are recorded without a fingerprint. Above 10 000 files, a monitoring gap is recorded.

The agent is **not tamper-proof**: a student can stop it, edit its local files or work elsewhere. Missing activity and lost connections are visible to the teacher.

## Network loss and restarts

Every event is written to a local queue before it is sent, so nothing is lost when Wi-Fi drops: the terminal stays open, capture continues, and the queue is sent when the connection returns (each event has a unique ID, so nothing is stored twice). If the connection is lost for more than 5 minutes, the teacher's server closes the connection; start the agent again to continue in the same lab session. Events left in the queue are sent after the next login. At the end of the lab, the agent warns two minutes before, then closes the terminal.

Local files (queue, file state) are created readable only by you where the operating system supports it. The password and the login token are never written to disk.

## Fixed parameters

These agent values (SRS §2.13) are constants in `src/constants.js`, not settings: every student runs the same agent, so they are changed in code and released together. Server-side values (`HEARTBEAT_STALE_SECONDS`, `RECONNECT_GRACE_SECONDS`, `LAB_ENDING_WARNING_SECONDS`, `EVENT_BATCH_MAX_COUNT`, …) are set in `backend/.env` (see `backend/.env.example`).

| Parameter | Value | Meaning |
|---|---|---|
| `HEARTBEAT_INTERVAL_SECONDS` | 10 | Heartbeat (`GET /api/agent/status`) interval |
| `FILE_SCAN_INTERVAL_SECONDS` | 5 | Workspace scan interval (plus file-system notifications) |
| `FILE_HASH_MAX_BYTES` | 5 MB | Larger files are recorded without a SHA-256 fingerprint |
| `FILE_MAX_COUNT` | 10 000 | Above this, a monitoring gap is recorded |
| `FILE_CONTENT_MAX_BYTES` | not used | File contents are never sent (Phase 7 privacy decision) |
| `RETRY_MIN_SECONDS` / `RETRY_MAX_SECONDS` | 1 / 60 | Exponential back-off of event delivery |
| `SHUTDOWN_FLUSH_SECONDS` | 10 | Time spent sending queued events on exit |
| `SHELL_TERMINATION_GRACE_SECONDS` | 15 | Time the shell gets to close at the lab end before it is stopped |
| Batch limits | 100 events / 256 KB | Below the server's `EVENT_BATCH_MAX_COUNT` / `EVENT_BATCH_MAX_BYTES` |

## Tests

```bash
cd agent && npm test
```

The tests use temporary folders and a local stub server; they include the real Bash and PowerShell hooks and the launchers when those shells are installed.
