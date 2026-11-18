# Terminal & Monitoring Audit

> Update 2026-11-18: this file documents the **current** (baseline) monitoring. The approved replacement is in `monitoring-agent-design.md`. Telnet and `welcome.py` will not be introduced.

## Headline facts

- **There is no Telnet workflow** and **no `welcome.py`** in this project. Searched the whole tree: no telnet daemon config, no Python login shell, no PAM/inetd setup.
- The actual model is a **local Bash wrapper**: the student runs `scripts/start_lab.sh` on their own machine. It opens a nested interactive `bash` with a generated rcfile that reports commands to the backend over HTTP (`curl`).

## Actual workflow (from `scripts/start_lab.sh`)

1. `config.sh` loads `LAB_BACKEND_URL` from the root `.env` (`config.sh:9-12`).
2. `LOGIN_ID=$(whoami)` (`start_lab.sh:18`), which is the **only** identity check.
3. `POST /api/start-session {"login_id": ...}`. The backend maps login_id → usn, checks for an active lab window, rejects duplicates and inserts a row. It returns `session_id`.
4. Creates `lab_users/<login_id>/` as the working directory (`start_lab.sh:53-54`).
5. Launches `track_files.sh <session_id> <dir> <url>` in the background. Its stdout is redirected to `sessions/<id>.log` **locally** (`start_lab.sh:61`).
6. Writes `lab_users/<login_id>/.bash_init`, which contains a `DEBUG` trap that `curl`s every command to `/api/log-command` (`start_lab.sh:88-99`).
7. Starts a background poller that hits `/api/current-lab` every 5 s and sends `SIGHUP` to the wrapper when the response is `null`/empty (`start_lab.sh:102-114`).
8. `bash --rcfile .bash_init` gives the student an interactive shell.
9. An `EXIT/SIGINT/SIGTERM/SIGHUP` trap calls `/api/end-session` and kills the tracker and poller (`start_lab.sh:68-78`).

## Student authentication

**MISSING.** Identity = OS username sent in plaintext JSON. There is no password, token or device binding. Any machine can impersonate any registered student with a single `curl`. The returned `session_id` is a sequential integer and acts as the only "credential" for all later log calls, and the backend does not even check it (backend-audit S4).

## Command monitoring — status: PARTIAL / DEFECTIVE

| Aspect | Finding |
|---|---|
| Mechanism | Bash `trap '_lab_log_cmd' DEBUG` in the generated rcfile |
| Persistence | Backend appends to `sessions/<id>_commands.log` (flat file). DB table `activity_logs` unused |
| **Quoting defect (verified)** | `echo -n \"$CMD\"` inside the command substitution adds literal `"` characters, so every stored command is wrapped in quotes. Evidence: `sessions/6_commands.log` contains `"pwd"`, `"ls"`, ... |
| No timestamps | Lines are stored without time, user or cwd, so ordering relies on file append order |
| No output capture | `activity_logs.output` exists but nothing captures stdout/stderr |
| Granularity | DEBUG fires per *simple command*, so pipelines and compound commands are split. Fires for commands inside functions and prompt hooks too |
| Async & lossy | Each command spawns a background `curl` with output discarded. Failures are silent and ordering is not guaranteed |
| Dependency | Requires `python3` on the student machine for JSON encoding |
| **Trivially bypassable** | Student can run `trap - DEBUG`, `exec bash --norc`, `sh`, open another terminal, or simply not use the wrapper. Nothing on the server side detects this |
| Leftover state | Generated `.bash_init` files with hard-coded LAN URLs and session IDs persist in `lab_users/*/` after sessions end |

## File-operation monitoring — status: DEFECTIVE (non-macOS) / UNVERIFIED (macOS)

`scripts/track_files.sh` polls every 10 s:
- `find` all non-hidden regular files under `lab_users/<login>/`
- keep only text files via `file -I` (**macOS/BSD-only flag**)
- hash the first 200 lines with `md5` (**macOS-only command**)
- diff against a temp state file → emit `CREATED` / `MODIFIED` / `DELETED`, and send events plus up to 200 lines of content to `/api/log-file`

| Aspect | Finding |
|---|---|
| **Platform defect (verified)** | On GNU `file` (Linux, Git Bash) `file -I` fails with `unknown option -- I`, so no file passes the filter and **no file is ever tracked**. `md5` is not found either. Verified on the audit machine. Matches evidence: `sessions/6.log` has no events although `lab_users/<student-a>/hello.txt` exists |
| Hard-coded 1-hour cut-off | Tracker exits after 3600 s regardless of lab duration (`track_files.sh:102-110`) |
| Exits on one failed health check | A single non-200 from `/api/health` kills tracking for the rest of the session (`track_files.sh:43-47`) |
| Content truncation | Only the first 200 lines are hashed/sent, so changes beyond line 200 are invisible |
| Hidden files ignored | `! -path "*/.*"` lets students hide work in dot-directories |
| Scope | Only `lab_users/<login>/`. Work elsewhere is invisible |
| Event delivery | 4 separate HTTP calls per change (`EVENT`, `START`, content, `END`). Concurrent writers can interleave the multi-line block. Text-protocol parsing in the frontend depends on these markers |
| Grep bug | `grep -q "^${file}\|"` treats the filename as a regex, so paths containing `.`, `[`, `*` can mis-match |
| **Duplicate writer** | `start_lab.sh:61` redirects tracker stdout into `sessions/<id>.log` while the backend also appends API events to the *same* file. When student and backend share the project directory (single-machine demo), each event appears twice, once without content |
| Persistence | Flat files only. `file_snapshots` table unused |

## Session termination — status: PARTIAL / likely DEFECTIVE

- The poller sends `SIGHUP` to the wrapper PID (`start_lab.sh:109`). Bash **defers trap execution while waiting on a foreground child**, so the wrapper's cleanup runs only after the student's interactive `bash` exits. The student's shell is not forcibly closed; they only see a message. (Based on documented Bash semantics; not executed → **UNVERIFIED**, high likelihood.)
- The poller treats any empty response (network glitch) as "session ended".
- The poller watches the *global* current lab, not the student's own session.
- If the script is killed with `SIGKILL` or the machine powers off, `/api/end-session` is never sent, the session row stays open, and the student gets `409` on re-join (backend B6).

## How events are recorded and persisted

```
student bash ──DEBUG trap──curl──▶ POST /api/log-command ──appendFileSync──▶ sessions/<id>_commands.log
track_files.sh ──curl x4/event──▶ POST /api/log-file   ──appendFileSync──▶ sessions/<id>.log
                └─stdout redirect (local)────────────────────────────────▶ sessions/<id>.log (same name)
teacher dashboard ◀── GET /api/active-sessions (readFileSync of whole files, every 5 s)
```

No database persistence, no rotation, no retention policy. `sessions/` is git-ignored, so logs are not archived anywhere. Logs of *closed* sessions are never served (the API only returns open sessions), so **there is no history view of past activity**.

## Legacy artefacts

- `test_track.sh` queries `file_snapshots` via `psql`, which points to an earlier design where student machines talked to Postgres directly.
- `scripts/sessions/<USN>_10` contains `script: INSERT: No such file or directory`, a leftover from an earlier design that used the `script(1)` command.
