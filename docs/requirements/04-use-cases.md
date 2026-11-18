# 4. Use Cases

System boundary: **LAB_TRACKER2**, consisting of the teacher dashboard, the backend with its database, and the Student Monitoring Agent with its launchers. Actors: Teacher, Student, Administrator, System Clock (`01-introduction.md` §1.6).

## 4.1 Use-case catalogue

| UC | Name | Primary actor | Tag | Related FRs |
|---|---|---|---|---|
| UC-01 | Log In (Teacher) | Teacher | [E\*] | FR-TA-01/02/03/05/06 |
| UC-02 | Log Out (Teacher) | Teacher | [E] | FR-TA-04 |
| UC-03 | Start Lab Now | Teacher | [E] | FR-LM-01/03/08/09 |
| UC-04 | Schedule Lab | Teacher | [E] | FR-LM-02/03/05/08/09, FR-TM-08 |
| UC-05 | Cancel Scheduled Lab | Teacher | [E\*] | FR-LM-07, FR-TM-07 |
| UC-06 | End Lab Early | Teacher | [E\*] | FR-LM-06, FR-PC-10, FR-AT-05 |
| UC-07 | Monitor Active Students | Teacher | [E\*] | FR-TM-01/02/05 |
| UC-08 | View Student Activity | Teacher | [E\*] | FR-TM-03/04/06/09 |
| UC-09 | View Attendance | Teacher | [E\*] | FR-AT-01..07 |
| UC-10 | Browse Lab History | Teacher | [N] | FR-HI-01/02 |
| UC-11 | Search Students & View Student History | Teacher | [N] | FR-HI-03/04 |
| UC-12 | Join Lab | Student | [E\*] | FR-SA-01..08, FR-PC-01..04 |
| UC-13 | Work in Monitored Shell | Student | [E\*] | FR-CM-01..08 |
| UC-14 | Capture Workspace File Changes | Student (initiates by editing files) | [E\*] | FR-FM-01..09 |
| UC-15 | Deliver Monitoring Events | *(included; no direct actor)* | [N] | FR-ED-01..11 |
| UC-16 | Reconnect to Lab | Student | [N] | FR-PC-03/06/07/08/12, FR-FM-05 |
| UC-17 | Leave Lab | Student | [E\*] | FR-SA-09, FR-PC-13 |
| UC-18 | Expire Connections and Labs | System Clock | [N] | FR-LM-04, FR-PC-06/08/10, FR-AT-05 |
| UC-19 | Finalise Attendance | *(included)* | [N] | FR-AT-05 |
| UC-20 | Provision Credentials | Administrator | [N] | FR-AD-02/03/06 |
| UC-21 | Prepare and Configure System | Administrator | [N] | FR-AD-01/04/05/07, FR-LG-01 |

## 4.2 Relationships (for the UML use-case diagram)

| From | Relationship | To | Notes |
|---|---|---|---|
| UC-12 Join Lab | «include» | Authenticate Student (sub-flow) | Credential check |
| UC-13 Work in Monitored Shell | «include» | UC-15 Deliver Monitoring Events | |
| UC-14 Capture File Changes | «include» | UC-15 Deliver Monitoring Events | |
| UC-16 Reconnect | «extend» | UC-12 Join Lab | Extension point: *participation already exists* |
| UC-06 End Lab Early | «include» | UC-19 Finalise Attendance | |
| UC-18 Expire Connections and Labs | «include» | UC-19 Finalise Attendance | When the occurrence end time passes |
| UC-08 View Student Activity | «extend» | UC-07 Monitor Active Students | Extension point: *teacher selects a student* |
| UC-03..UC-11 | precondition | UC-01 Log In | Teacher authenticated |
| UC-05 Cancel | «extend» | UC-04 Schedule Lab | Optional follow-up |

Actor responsibilities:

| Actor | Responsibilities |
|---|---|
| Teacher | Authenticate; create, schedule, cancel and end lab occurrences; observe participation and activity; review attendance and history |
| Student | Run the launcher; authenticate; do lab work in the monitored shell and workspace; leave by exiting the shell |
| Administrator | Install and configure the backend and agent; run migrations and cleanup; provision student and teacher credentials; set configurable thresholds; set up the LAN (IP, firewall) |
| System Clock | Trigger activation and expiry of occurrences, stale and grace transitions of connections, and attendance freezing |

## 4.3 Fully dressed use cases (core)

### UC-04 Schedule Lab
- **Actor:** Teacher · **Preconditions:** teacher authenticated (UC-01); no occurrence running.
- **Main flow:**
  1. Teacher enters date, time and duration (form prefilled with local date and next 5-min slot).
  2. Teacher selects *Schedule*.
  3. System validates duration, start time and overlap (FR-LM-03).
  4. System creates the occurrence with creator = teacher, lab definition = default (FR-LM-08/09).
  5. Dashboard shows a countdown to the start (FR-LM-05).
- **Alternatives:** 3a validation fails → error shown, nothing created (FR-TM-07). 1a teacher chooses *Now* → UC-03 (start = now).
- **Postcondition:** occurrence stored in state `scheduled`. It activates automatically at its start time (UC-18).

### UC-06 End Lab Early
- **Actor:** Teacher · **Precondition:** an occurrence is active.
- **Main flow:**
  1. Teacher selects *Stop Session*.
  2. System sets the occurrence end to now and state `ended`.
  3. System closes all open connections of this occurrence (reason `teacher_ended`) and its participations.
  4. «include» UC-19 Finalise Attendance.
  5. Within one heartbeat interval each agent receives `ended`, warns, flushes and terminates its shell (FR-PC-11).
  6. Dashboard shows the final attendance.
- **Alternative:** 2a the occurrence has already ended (race with the clock) → no change; dashboard refreshes.
- **Postcondition:** no open connections for the occurrence; attendance records frozen.

### UC-12 Join Lab
- **Actor:** Student · **Preconditions:** Node.js ≥ 20 installed; student registered with a password; backend reachable on the LAN.
- **Main flow:**
  1. Student runs the launcher for their platform.
  2. Launcher checks prerequisites (FR-SA-02) and starts the agent.
  3. Agent prompts for login ID (OS username suggested) and password (hidden).
  4. Backend authenticates the student (FR-SA-04), confirms an active occurrence, creates the participation (first time) and a connection, and returns a student token, occurrence end and server time.
  5. Agent validates the workspace (FR-SA-08) and loads or initialises its local state.
  6. Agent shows the monitoring notice (FR-SA-06).
  7. Agent starts file monitoring (baseline scan) and heartbeats, then launches the shell with the hook in the workspace.
  8. Student receives the prompt. → UC-13 / UC-14.
- **Alternatives:**
  - 2a prerequisite missing → message and exit.
  - 4a bad credentials → generic error; retry up to 3 times, then exit.
  - 4b no active occurrence → message with next scheduled start, exit (FR-SA-05).
  - 4c participation already exists → «extend» UC-16.
  - 4d student has another open connection → it is superseded (FR-PC-04).
  - 5a workspace refused → message and exit (connection closed with `student_exit`).
- **Postcondition:** connection `active`; monitoring running.

### UC-13 Work in Monitored Shell
- **Actor:** Student · **Precondition:** UC-12 completed.
- **Main flow:**
  1. Student types a command and presses Enter.
  2. Shell executes it and returns to the prompt.
  3. Hook writes a local record (text, time, cwd, exit status, history number).
  4. Agent reads the record, applies redaction, creates an event and queues it durably.
  5. «include» UC-15.
- **Alternatives:** 1a empty line → no record (FR-CM-07). 1b command prompts for a password → typed input is not recorded (FR-CM-04). 3a hook disabled by the student → nothing recorded (documented limitation FR-CM-08).
- **Postcondition:** event in local queue, later stored once.

### UC-15 Deliver Monitoring Events (included)
- **Main flow:**
  1. Agent takes the oldest unacknowledged events within batch limits.
  2. Sends them with the student token.
  3. Backend validates the token, then validates each event (schema, time window).
  4. Backend inserts new events idempotently and links them to participation and connection from the token.
  5. Backend returns accepted, duplicate and rejected IDs.
  6. Agent removes accepted and duplicate events from the queue and records rejected ones for diagnostics.
- **Alternatives:** 2a network error, timeout, 5xx or 429 → backoff and retry (FR-ED-03). 3a token revoked or superseded → agent stops and keeps the queue (FR-ED-10).
- **Postcondition:** each event stored exactly once, or explicitly rejected.

### UC-16 Reconnect to Lab
- **Actor:** Student (or the agent automatically) · **Trigger:** network restored, or agent relaunched.
- **Flow A (network blip, same agent):**
  1. Heartbeats fail. The connection becomes `stale` on the server after `HEARTBEAT_STALE_SECONDS`.
  2. Agent keeps capturing to the queue and never kills the shell.
  3. Heartbeat succeeds within the grace period → the same connection is `active` again (FR-PC-07).
  4. Queue drains.
- **Flow B (agent relaunched, or grace period exceeded):**
  1. Student runs the launcher again → UC-12 steps 1–4.
  2. Backend finds the existing participation, opens a new connection and supersedes any open one.
  3. Agent loads the persisted file state (no baseline storm) and delivers leftover queued events.
- **Postcondition:** same participation; attendance accumulates across connections.

### UC-18 Expire Connections and Labs
- **Actor:** System Clock (reaper, every ≤ 30 s).
- **Flow:**
  1. Mark connections without a heartbeat for `HEARTBEAT_STALE_SECONDS` as `stale`.
  2. Close connections stale longer than `RECONNECT_GRACE_SECONDS` (reason `heartbeat_timeout`).
  3. For occurrences whose end time has passed and that are not finalised: close their connections and participations (reason `lab_ended`) and «include» UC-19.
  4. Scheduled occurrences whose start time has arrived are reported as active by queries (time-driven, FR-LM-04).
- **Postcondition:** server state consistent within NFR-REL-07 bounds.

## 4.4 Brief use cases

| UC | Brief description |
|---|---|
| UC-01 | Teacher submits credentials; on success the token is stored and the dashboard loads; on failure a generic error is shown. A stored token is validated on load. |
| UC-02 | Teacher logs out; token and teacher info are cleared; the login screen is shown. |
| UC-03 | As UC-04, with start = now; the dashboard switches to elapsed-time display. |
| UC-05 | Teacher cancels a scheduled occurrence; it is marked cancelled with its times intact; the countdown disappears. |
| UC-07 | Dashboard polls; shows count and cards with name, USN, join time and connection status. |
| UC-08 | Teacher opens a student; command and file timelines load and update incrementally; redaction, truncation and gaps are indicated. |
| UC-09 | Teacher views provisional (running) or final (ended) attendance with status and connected minutes per student, including absentees. |
| UC-10 | Teacher lists past occurrences and opens one to see attendance and activity. |
| UC-11 | Teacher searches students by USN or name and opens a student's history across occurrences. |
| UC-14 | Agent scans the workspace periodically or on a watcher trigger, detects created, modified and deleted files, captures bounded content and queues events («include» UC-15). |
| UC-17 | Student exits the shell; agent does a final scan, flushes for a bounded time, logs out (`student_exit`) and exits. The participation stays open until the occurrence ends. |
| UC-19 | Compute final status per roster student from connection intervals and the configured thresholds; store attendance records; mark the occurrence finalised. |
| UC-20 | Administrator runs CLI tools to set or reset a student's password, or to hash existing teacher passwords. |
| UC-21 | Administrator sets configuration (`.env`), runs migrations (and the cleanup tool when needed), starts the backend, and checks the health endpoint from a student laptop. |
