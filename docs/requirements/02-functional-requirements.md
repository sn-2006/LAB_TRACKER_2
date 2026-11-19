# 2. Functional Requirements

Tags, priorities and sources: see `01-introduction.md` §1.1. Configurable parameters are named in `CAPS` and listed in §2.12.
"Evidence" points to existing code for [E]/[E\*] items.

## 2.1 Teacher authentication (FR-TA)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-TA-01 | [E\*] | M | A teacher shall log in with login ID and password. On success the system shall issue a signed teacher token valid for `TEACHER_TOKEN_TTL` (current behaviour: 12 h). | ORIG `server.js:39-71` |
| FR-TA-02 | [E\*] | M | The system shall verify teacher passwords against a salted adaptive hash (bcrypt). *Amended in Phase 4 (decision D3, option A):* existing plaintext passwords are converted by the admin tool (FR-AD-03) before the new backend is used; the server never compares plaintext passwords, so the former "accepted once and replaced on login" path does not exist. | AUD S2/TD-02 |
| FR-TA-03 | [E] | M | Every teacher-only operation shall require a valid teacher token. A missing, invalid or expired token yields HTTP 401, and the dashboard returns to the login screen. | ORIG `requireAuth` `server.js:20-33`; `App.jsx:81` |
| FR-TA-04 | [E] | M | A teacher shall be able to log out. The dashboard shall discard the stored token and teacher details. | ORIG `App.jsx:66-71` |
| FR-TA-05 | [E\*] | S | On loading, the dashboard shall validate a stored token (`GET /api/me`) before showing monitoring data. | ORIG `/api/me` exists but is unused |
| FR-TA-06 | [N] | M | Login failure messages shall not reveal whether the login ID exists. | ORIG (already generic); SEC |

## 2.2 Lab occurrence management (FR-LM)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-LM-01 | [E] | M | A teacher shall start a lab occurrence immediately for a duration given in minutes. | ORIG `/api/start-lab`, `App.jsx:188` |
| FR-LM-02 | [E] | M | A teacher shall schedule a lab occurrence for a future local date and time with a duration. | ORIG same |
| FR-LM-03 | [E\*] | M | The system shall reject: a duration that is not a positive integer or exceeds `MAX_LAB_MINUTES`; a scheduled start earlier than now − `SCHEDULE_PAST_TOLERANCE`; an occurrence overlapping another non-cancelled, non-ended occurrence. | AUD B2–B4 |
| FR-LM-04 | [E] | M | An occurrence shall become active automatically at its start time and inactive at its end time, without teacher action. | ORIG `/api/current-lab`, `/api/start-session` window check |
| FR-LM-05 | [E] | M | The dashboard shall show the elapsed time of the active occurrence and a countdown to the next scheduled one. | ORIG `App.jsx:136-166` |
| FR-LM-06 | [E\*] | M | A teacher shall end a running occurrence early. Its end time becomes now; only **that** occurrence's open connections and participations are closed; attendance is finalised (FR-AT-05). | ORIG `/api/end-lab`; AUD B5/TD-13 |
| FR-LM-07 | [E\*] | M | A teacher shall cancel a scheduled occurrence. It is marked cancelled; its start and end times are not altered; no student can join it. | AUD B5 |
| FR-LM-08 | [N] | M | Each occurrence shall record the teacher who created it. | AUD B1 |
| FR-LM-09 | [E\*] | S | Each occurrence shall be associated with a lab definition. The current fixed association (`lab_id = 1`) remains the default until OD-05 is resolved. | ORIG `server.js:226`; AUD B1 |
| FR-LM-10 | [E] | M | The system shall provide a read-only query of the currently active occurrence (start and end time only). | ORIG `/api/current-lab` |

## 2.3 Student access via the Monitoring Agent (FR-SA)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-SA-01 | [E\*] | M | A student shall start monitoring with one launcher command: `scripts/start_lab.sh` (Linux, Git Bash, WSL) or `scripts/start_lab.ps1` / `start_lab.cmd` (Windows PowerShell). The launcher shall start the agent and shall not itself perform monitoring. | ORIG `start_lab.sh`; WF 1-2; ADR D2 |
| FR-SA-02 | [N] | M | The launcher shall verify that Node.js ≥ 20 is available and the backend is reachable, and print a corrective message if not. | COR C5 |
| FR-SA-03 | [N] | M | The agent shall ask for login ID and password. The password shall not be echoed, stored on disk, or logged. The OS username may be offered as the default login ID. | WF 3; RS; ORIG `whoami` |
| FR-SA-04 | [N] | M | The backend shall authenticate students against a bcrypt password hash and reject unregistered or inactive students with a generic message. | WF 3; AUD TD-04 |
| FR-SA-05 | [E\*] | M | If no occurrence is active, login shall be refused. The agent shall tell the student, including the next scheduled start if one exists, and exit. Waiting mode is OD-04. | ORIG `start-session` 403; WF 5 |
| FR-SA-06 | [N] | M | Before monitoring starts, the agent shall display a notice stating what is monitored (command lines entered in this shell; files in workspace path *P*), until when, and that passwords typed at prompts are not captured. | RS "authorised activity" |
| FR-SA-07 | [E\*] | M | The agent shall open an interactive shell (Bash or PowerShell) with its working directory set to the workspace. The default workspace is `lab_users/<login_id>/`, overridable by configuration. | ORIG `start_lab.sh:53-81` |
| FR-SA-08 | [N] | M | The agent shall refuse a workspace that is a filesystem root, drive root or the user's home directory itself. | RS "approved scope" |
| FR-SA-09 | [E\*] | M | When the student exits the shell or interrupts the agent, the agent shall stop capture, perform a final file scan, attempt delivery of pending events for up to `SHUTDOWN_FLUSH_SECONDS`, notify the backend (logout) and exit. | ORIG `cleanup` `start_lab.sh:68-78`; WF 12 |

## 2.4 Participation, connection and session lifecycle (FR-PC)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-PC-01 | [N] | M | A student's first successful login during an occurrence shall create exactly one participation for (student, occurrence). | ADR D9 |
| FR-PC-02 | [E\*] | M | Every successful login shall create a connection linked to the participation, recording login time, client platform, hostname and agent version. | ORIG `student_lab_sessions`; ADR D9 |
| FR-PC-03 | [N] | M | A login during the same occurrence after disconnection shall resume the existing participation and shall not be rejected as a duplicate. | WF 13; AUD TD-12 |
| FR-PC-04 | [N] | M | A student shall have at most one open connection. A new login closes the previous one (reason `superseded`), and the superseded agent shall stop monitoring at its next heartbeat. | ADR D9; AUD B8 |
| FR-PC-05 | [N] | M | The agent shall send a heartbeat every `HEARTBEAT_INTERVAL_SECONDS`. The backend records the connection's last-seen time and returns the occurrence state (`active`, `ending`, `ended`, `revoked`) and server time. | ADR D6, D10 |
| FR-PC-06 | [N] | M | A connection without heartbeat for `HEARTBEAT_STALE_SECONDS` shall be marked `stale`. Its participation is unaffected. | COR C1 |
| FR-PC-07 | [N] | M | If heartbeats resume within `RECONNECT_GRACE_SECONDS` of becoming stale, the same connection shall return to `active` without creating a new connection. | COR C1 |
| FR-PC-08 | [N] | M | A connection stale for longer than `RECONNECT_GRACE_SECONDS` shall be closed with logout time = last-seen time and reason `heartbeat_timeout`. The participation remains open, and a later login opens a new connection in it. | COR C1 |
| FR-PC-09 | [N] | M | Missed heartbeats shall never close a participation. Participations close only when their occurrence ends. | COR C1 |
| FR-PC-10 | [N] | M | When an occurrence ends (time or teacher), the system shall close all its open connections (reason `lab_ended` or `teacher_ended`) and participations. Starting `LAB_ENDING_WARNING_SECONDS` before the end, heartbeats report `ending`. | ADR D10; AUD TD-12 |
| FR-PC-11 | [N] | M | On `ending` the agent shall warn the student in the terminal. On `ended` or `revoked` it shall stop capture, flush, and terminate the shell after `SHELL_TERMINATION_GRACE_SECONDS`. | ADR D2; AUD TD-14 |
| FR-PC-12 | [N] | M | The agent shall not terminate the shell because of network loss. It shall continue capturing into the local queue until the last known occurrence end time. | COR C1; RS "recover after disconnection" |
| FR-PC-13 | [N] | S | Each closed connection shall record a close reason: `student_exit`, `superseded`, `heartbeat_timeout`, `lab_ended`, `teacher_ended`. | ADR D9 |

## 2.5 Command monitoring (FR-CM)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-CM-01 | [E\*] | M | The agent shall record each command line that is entered at the prompt of the agent-launched Bash or PowerShell shell and completes back to the prompt, once per line. | ORIG DEBUG trap; ADR D4; WF 8 |
| FR-CM-02 | [N] | M | Each command event shall include the command text, time, working directory, exit status (where the shell provides it), shell type and shell history number. | AUD monitoring-audit |
| FR-CM-03 | [E\*] | M | Command text shall be stored exactly as typed, without added quoting or escaping, including quotes, `$`, backslashes, Unicode and multi-line input. | AUD TD-11 (`sessions/6_commands.log`) |
| FR-CM-04 | [N] | M | Input typed in response to interactive prompts (e.g. `sudo`, `ssh`, `passwd`, `read -s`, `Read-Host`) shall not be captured. | RS "avoid capturing passwords" |
| FR-CM-05 | [N] | M | Before storage or transmission, the agent shall mask secrets inside command lines that match the defined redaction patterns, and mark such events as redacted. | RS; ADR SEC-9 |
| FR-CM-06 | [N] | M | Commands shall be captured only while the agent is in the monitoring state for an active occurrence. | RS "session boundaries" |
| FR-CM-07 | [N] | S | Pressing Enter on an empty line shall not create a duplicate record of the previous command. | Design §5 |
| FR-CM-08 | [N] | M | The documented capture limitations (`docs/audit/monitoring-agent-design.md` §5.4) shall be shown in the user documentation. The system shall not be described as capturing all commands. | COR C2 |

## 2.6 Filesystem monitoring (FR-FM)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-FM-01 | [E\*] | M | The agent shall detect creation, modification and deletion of files anywhere under the workspace within `FILE_SCAN_INTERVAL_SECONDS` of the change, on all supported platforms. | ORIG `track_files.sh`; AUD TD-10; WF 9 |
| FR-FM-02 | [E\*] | M | For created or modified text files up to `FILE_CONTENT_MAX_BYTES`, the full content shall be captured. Larger text files shall be truncated and flagged. Binary files shall be recorded with metadata only. | ORIG 200-line head |
| FR-FM-03 | [N] | M | File events shall include the workspace-relative path (forward slashes), size, SHA-256 hash and detection time. | Design §6 |
| FR-FM-04 | [N] | M | Files already present when monitoring first starts in a participation shall be recorded as `baseline`, not `created`. | Design §6 |
| FR-FM-05 | [N] | M | File state shall persist across agent restarts within the same participation, so that unchanged files are not reported again. | RS "avoid duplicates", WF 13 |
| FR-FM-06 | [E\*] | M | The agent's data directory, `.git/` and `node_modules/` shall be excluded. Other hidden files shall be monitored. | ORIG excluded all dot-files |
| FR-FM-07 | [N] | S | When the workspace exceeds `FILE_MAX_COUNT` files, or a file exceeds `FILE_HASH_MAX_BYTES`, the agent shall record a `monitor.gap` event or a metadata-only event instead of failing. | Design §6 |
| FR-FM-08 | [N] | S | If file watching or scanning is impaired, the agent shall record a `monitor.gap` event with reason and time span. | RS honesty |
| FR-FM-09 | [N] | M | File events produced between scans shall reflect final states only; intermediate versions are not guaranteed to be captured (documented limitation). | ADR §5 item 2 |

## 2.7 Event collection and delivery (FR-ED)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-ED-01 | [N] | M | Each event shall receive at capture time a globally unique ID, a per-connection sequence number and a capture timestamp. | ADR D7; RS "timestamps" |
| FR-ED-02 | [N] | M | Events shall be written to the local queue before any transmission, and shall survive agent restart and network outage. | RS "preserve captured events" |
| FR-ED-03 | [N] | M | The agent shall send events in authenticated batches and retry retryable failures (network error, timeout, 5xx, 429) with exponential backoff from `RETRY_MIN_SECONDS` to `RETRY_MAX_SECONDS` with jitter. | RS "retry" |
| FR-ED-04 | [N] | M | The backend shall store each event at most once, keyed by event ID. Re-sent events shall be acknowledged as `duplicate`. | RS "avoid duplicate storage" |
| FR-ED-05 | [N] | M | The backend shall associate each event with the student, participation and connection derived from the authenticated token, never from request-body fields. | AUD S4; RS "session association" |
| FR-ED-06 | [N] | M | The backend shall reject malformed events and events whose corrected time falls outside [connection login − `EVENT_WINDOW_TOLERANCE_SECONDS`, occurrence end + `EVENT_WINDOW_TOLERANCE_SECONDS`], returning a reason per event. The agent shall not retry rejected events. | RS "session boundaries" |
| FR-ED-07 | [N] | M | The backend shall store both the agent capture time (corrected by the clock offset measured at login and heartbeat) and the server receive time. | ADR §5 item 4 |
| FR-ED-08 | [E\*] | M | Monitoring events shall be persisted in PostgreSQL (`activity_logs`, `file_snapshots`, extended), not in flat files. | AUD TD-31 |
| FR-ED-09 | [N] | M | The backend shall reject batches larger than `EVENT_BATCH_MAX_COUNT` events or `EVENT_BATCH_MAX_BYTES` (HTTP 413). The agent shall size batches within these limits. | SEC |
| FR-ED-10 | [N] | M | The student token shall remain valid until the occurrence end + `RECONNECT_GRACE_SECONDS`, so that normal delivery never needs the password again. If the token is revoked or superseded, the agent shall stop and keep undelivered events in the local queue for delivery after the next login. | ADR D8 |
| FR-ED-11 | [N] | M | Acknowledged events shall be removed from the local queue. Rejected events shall be kept in a local diagnostics file. | ADR D7 |

## 2.8 Teacher monitoring dashboard (FR-TM)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-TM-01 | [E] | M | The dashboard shall show the number and list of students with an open participation in the active occurrence (name, USN, first join time). | ORIG `/api/active-sessions`, `App.jsx:401-519` |
| FR-TM-02 | [N] | M | Each listed student shall show connection status: `active`, `connection lost` (stale) or `disconnected` (participation open, no open connection). | COR C1 |
| FR-TM-03 | [E\*] | M | A teacher shall open a student detail view listing command events chronologically with time, working directory, exit status and command text. | ORIG modal `App.jsx:541-563` |
| FR-TM-04 | [E\*] | M | The detail view shall list file events grouped by full workspace-relative path, with event type, time and captured content. | ORIG `parseFileLogs`; AUD TD-21 |
| FR-TM-05 | [E\*] | M | Dashboard data shall refresh automatically at most every `DASHBOARD_POLL_SECONDS` (current: 5 s), retrieving only events newer than those already shown. | ORIG polling; AUD TD-34 |
| FR-TM-06 | [N] | S | The detail view shall indicate redacted commands, truncated or binary files, and monitoring gaps. | FR-CM-05, FR-FM-08 |
| FR-TM-07 | [E\*] | M | Failures of start, schedule, cancel and end actions shall be shown to the teacher. | AUD frontend (silent `catch`) |
| FR-TM-08 | [E\*] | S | The schedule form shall default to the teacher's local date and the next 5-minute time slot. | AUD TD-19 |
| FR-TM-09 | [E\*] | C | Activity of sessions recorded by the legacy flat-file mechanism shall remain viewable read-only (OD-15). | ORIG `sessions/*.log` |

## 2.9 Attendance (FR-AT)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-AT-01 | [N] | M | For each student and occurrence, the system shall compute connected time as the union of that participation's connection intervals clipped to the occurrence window. An open connection's interval ends at its last-seen time. | ADR D9; AUD B7 |
| FR-AT-02 | [N] | M | The system shall classify each registered student as `present`, `late`, `partial` or `absent` using the configurable `ATTENDANCE_PRESENT_PERCENT` and `ATTENDANCE_LATE_MINUTES`. **The proposed values 75 % and 10 min are pending confirmation (OD-01).** | COR C3; RDM "Present/Absent" |
| FR-AT-03 | [N] | M | A student in the attendance roster (OD-06) with no participation shall be `absent`. | RDM "Absent" |
| FR-AT-04 | [E\*] | M | A teacher shall view attendance for the active occurrence (provisional) and for ended occurrences (final). | ORIG `/api/attendance` |
| FR-AT-05 | [N] | M | When an occurrence ends, attendance shall be frozen into attendance records. Later configuration changes shall not alter frozen records. | RDM "Attendance is permanently stored" |
| FR-AT-06 | [N] | S | The attendance view shall show for each student first join, last seen, connected minutes and number of connections. | Supports explainability (OBJ-2) |
| FR-AT-07 | [N] | M | Whether time spent in the `stale` state counts as connected shall be configurable (OD-03). | COR C1 |

## 2.10 History and student registry (FR-HI)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-HI-01 | [N] | S | A teacher shall list past occurrences with date, start, end, duration, creating teacher, status (ended/cancelled) and attendance counts. | RDM `/api/lab-history` |
| FR-HI-02 | [N] | S | A teacher shall open a past occurrence and view its attendance and each participant's recorded events. | RDM `/api/lab-history/:id` |
| FR-HI-03 | [E\*] | S | A teacher shall list registered students and search them by USN or name. | RDM `/api/students`; ORIG dead search box `App.jsx:450` |
| FR-HI-04 | [N] | S | A teacher shall view a student's history: occurrences, attendance status, and a link to that student's activity in each. | RDM `/api/student/:usn/history` |

## 2.11 Administration (FR-AD)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-AD-01 | [N] | M | Database changes shall be applied through ordered, versioned migrations that record what has been applied and are safe to re-run. The existing schema forms the baseline. | AUD TD-42 |
| FR-AD-02 | [N] | M | An administrator shall set or reset a student's password with an admin command-line tool. | ADR D8 |
| FR-AD-03 | [N] | M | An administrator shall convert all teacher plaintext passwords to hashes with an admin command-line tool. | AUD TD-02 |
| FR-AD-04 | [E\*] | M | A health endpoint shall report service and database availability without exposing internal error text. | ORIG `/api/health`; AUD S7 |
| FR-AD-05 | [N] | M | At startup the backend shall validate configuration and refuse to start when a mandatory setting is missing or invalid (at least `JWT_SECRET`). | AUD TD-01 |
| FR-AD-06 | [E] | M | Students and teachers are registered by an administrator directly in the database (existing). Registration tooling is OD-12. | ORIG `schema.sql` seeds |
| FR-AD-07 | [N] | S | A data-cleanup tool shall report (dry run by default) and, on explicit request, correct inconsistent legacy data (multiple open sessions, invalid intervals) before constraints are enforced. | AUD database-audit |

## 2.12 Legacy endpoint retirement (FR-LG) (C4)

| ID | Tag | Pri | Requirement | Source / evidence |
|---|---|---|---|---|
| FR-LG-01 | [E\*] | M | The legacy student endpoints shall be disabled by default and enabled only when `LEGACY_STUDENT_API=true`. | COR C4 |
| FR-LG-02 | [N] | M | When enabled, they shall validate identifiers (positive integer, existing open session), return `Deprecation` and `Sunset` headers, and log a warning per call. | COR C4; AUD S3 |
| FR-LG-03 | [N] | M | They shall be removed in stages R3–R4 after the two-laptop validation passes and removal is approved. | COR C4 |

## 2.13 Configurable parameters (proposed defaults; all pending confirmation, OD-02)

| Parameter | Default | Used by |
|---|---|---|
| `TEACHER_TOKEN_TTL` | 12 h (existing) | FR-TA-01 |
| `MAX_LAB_MINUTES` | 480 | FR-LM-03 |
| `SCHEDULE_PAST_TOLERANCE` | 60 s | FR-LM-03 |
| `HEARTBEAT_INTERVAL_SECONDS` | 10 | FR-PC-05 |
| `HEARTBEAT_STALE_SECONDS` | 30 | FR-PC-06 |
| `RECONNECT_GRACE_SECONDS` | 300 | FR-PC-07/08, FR-ED-10 |
| `LAB_ENDING_WARNING_SECONDS` | 120 | FR-PC-10 |
| `SHELL_TERMINATION_GRACE_SECONDS` | 15 | FR-PC-11 |
| `SHUTDOWN_FLUSH_SECONDS` | 10 | FR-SA-09 |
| `FILE_SCAN_INTERVAL_SECONDS` | 5 | FR-FM-01 |
| `FILE_CONTENT_MAX_BYTES` | 262 144 | FR-FM-02 |
| `FILE_HASH_MAX_BYTES` | 5 MB | FR-FM-07 |
| `FILE_MAX_COUNT` | 10 000 | FR-FM-07 |
| `RETRY_MIN_SECONDS` / `RETRY_MAX_SECONDS` | 1 / 60 | FR-ED-03 |
| `EVENT_BATCH_MAX_COUNT` / `EVENT_BATCH_MAX_BYTES` | 100 / 512 KB | FR-ED-09 |
| `EVENT_WINDOW_TOLERANCE_SECONDS` | 60 | FR-ED-06 |
| `DASHBOARD_POLL_SECONDS` | 5 (existing) | FR-TM-05 |
| `ATTENDANCE_PRESENT_PERCENT` | 75 (**pending**) | FR-AT-02 |
| `ATTENDANCE_LATE_MINUTES` | 10 (**pending**) | FR-AT-02 |
| `ATTENDANCE_COUNT_STALE` | false (OD-03) | FR-AT-07 |
| `LEGACY_STUDENT_API` | false | FR-LG-01 |
| `CORS_ORIGINS` | dashboard origin | SEC-07 |
