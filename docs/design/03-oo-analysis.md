# Task 3: Object-Oriented Analysis (Unit III)

## 3.1 Actors

| Actor | Kind | Goal |
|---|---|---|
| Teacher | Primary, human | Run labs and obtain activity and attendance |
| Student | Primary, human | Join a lab and do lab work while monitored |
| Administrator | Primary, human | Configure the system and provision credentials |
| System Clock | Secondary, time | Trigger activation, expiry and finalisation |

## 3.2 Detailed use cases (faculty format)

### UC-12 Join Lab
- **Actor:** Student
- **Pre-condition:**
  - The student is registered and has a password.
  - Node.js 20+ is installed on the student laptop.
  - The teacher's backend is reachable over the Wi-Fi network.
- **Main flow:**
  1. The student runs the launcher.
  2. The launcher checks Node.js and the backend health and starts the agent.
  3. The agent asks for the login ID (OS username suggested) and the password (hidden).
  4. The backend verifies the credentials.
  5. The backend finds the active lab session.
  6. The backend creates the student's participation and a connection, and returns a token and the session end time.
  7. The agent shows the monitoring notice.
  8. The agent starts file monitoring and the status heartbeat.
  9. The agent opens a shell in the student's workspace.
- **Alternate flows:**
  - 2a Node.js missing or backend unreachable → message, end.
  - 4a Wrong credentials → error; three attempts, then end.
  - 5a No active lab session → message with the next start time, end.
  - 6a Participation already exists → it is resumed (UC-16).
  - 6b Another open connection exists → it is closed as superseded.
  - 7a Workspace not allowed → message, end.
- **Post-condition:** the participation is open; the connection is active; monitoring is running.

### UC-13 Work in Monitored Shell (includes UC-15 Deliver Monitoring Events)
- **Actor:** Student
- **Pre-condition:** UC-12 completed.
- **Main flow:**
  1. The student types a command and presses Enter.
  2. The shell executes it and returns to the prompt.
  3. The hook writes a record to the local spool.
  4. The agent reads it, removes secrets from the command line, and creates a command event with a unique ID.
  5. The agent stores the event in the queue.
  6. The agent sends queued events in a batch.
  7. The backend checks the token and the session window, stores new events once, and reports duplicates and rejections.
  8. The agent removes acknowledged events.
- **Alternate flows:**
  - 1a Empty line → nothing recorded.
  - 1b A program asks for a password → the typed input is not recorded.
  - 6a Network down → events stay in the queue; retry with backoff.
  - 7a Token revoked → delivery stops; events are kept.
- **Post-condition:** the command is stored exactly once, or is waiting in the queue.

### UC-06 End Lab Early (includes UC-19 Finalise Attendance)
- **Actor:** Teacher
- **Pre-condition:** the teacher is logged in; a lab session is active.
- **Main flow:**
  1. The teacher selects Stop Session.
  2. The system sets the session's end time to now.
  3. The system closes all open connections of that session.
  4. The system computes each roster student's status with the attendance policy and stores the attendance records.
  5. Each agent receives "ended" at its next heartbeat, warns the student, sends its remaining events and closes the shell.
  6. The dashboard shows the final attendance.
- **Alternate flows:**
  - 2a The session has already ended → no change; the dashboard refreshes.
  - 5a An agent is offline → it stops at the last known end time, and its connection is closed by expiry.
- **Post-condition:** the session is ENDED; no connections are open; attendance is frozen.

### UC-16 Reconnect to Lab
- **Actor:** Student
- **Pre-condition:** the student has a participation in the active session.
- **Main flow:**
  1. The agent loses the network; capture continues locally.
  2. The connection becomes stale on the server.
  3. A heartbeat succeeds within the grace period.
  4. The same connection is active again.
  5. Queued events are delivered.
- **Alternate flow:**
  - 3a The grace period is exceeded → the connection is closed (heartbeat timeout). The student relaunches; the backend reuses the participation and opens a new connection; the agent resumes its file state without re-reporting files.
- **Post-condition:** the same participation; connected time accumulates.

## 3.3 Noun-phrase analysis

Nouns were taken from the use cases above, SRS §2 and the team's draft. Classification: **R** relevant class · **A** attribute (not a class) · **I** irrelevant · **F** fuzzy (needs thought; resolution given).

| Noun phrase | Class. | Reason / resolution |
|---|---|---|
| teacher | R | Actor with persistent data → `Teacher` |
| student | R | Actor with persistent data → `Student` |
| user | R | Common superclass for authentication → `User` |
| administrator | I | Actor only. Works through CLI tools; no stored state of its own |
| lab | R | Existing `lab_sessions` row ("OS Lab") → `Lab` |
| lab session / session | F → R | Ambiguous: definition or occurrence? Resolved as `LabSession` = occurrence; `Lab` = definition |
| participation | R | Needed for reconnect and attendance → `Participation` |
| connection / login | R | One agent login with heartbeats → `Connection` |
| student lab session (draft) | F → R | Split into Participation + Connection (`04-oo-design.md` §4.4) |
| attendance | F → R | A per-student result per session → `AttendanceRecord` |
| attendance rule / threshold | R | Interchangeable rule → `AttendancePolicy` |
| status (attendance) | A | Enumeration `AttendanceStatus` |
| lab history / history | F → I | No own state; a query over ended sessions → `HistoryService` operation, not an entity |
| command | R | Captured fact with identity → `CommandEvent` |
| command line, working directory, exit status | A | Attributes of CommandEvent |
| file, file content, hash | F → R | The *change* is the fact → `FileEvent`. Content and hash are attributes. The student's file itself is not modelled |
| event | R | Common base → `MonitoringEvent` |
| event ID | A | Idempotency key attribute |
| monitoring gap, agent start/stop | R | Recorded facts → `AgentEvent` |
| queue, batch | R / A | Durable queue → `EventQueue`; batch = transient collection |
| agent | R | Lifecycle controller → `MonitoringAgent` |
| launcher | I | A script outside the object model (boundary) |
| shell, prompt, hook | F → R | Platform differences need a uniform interface → `ShellAdapter` (+ Bash/PowerShell). Prompt is irrelevant |
| password | A | Stored only as `passwordHash` |
| token, credentials | F → A | Value objects (`TokenClaims`, `Credentials`), not entities |
| workspace | A | Path attribute of `AgentConfig` |
| heartbeat | F → A | An operation (`recordHeartbeat`) plus the `lastSeenAt` attribute |
| grace period, timeout | A | Configuration values |
| dashboard | I | UI (view), not a domain class |
| backend, server, network, Wi-Fi, laptop | I | Deployment nodes, not classes |
| clock | F → R | Injected `Clock` interface so time-driven logic can be tested |
| notice | I | Text shown by the agent |
| database, table | I | Persistence (repositories) |
| schedule, duration | A | `startTime` / `endTime` of LabSession |
| platform, hostname, agent version | A | `ClientInfo` value object on Connection |

## 3.4 Use-case driven confirmation and refinement

| Diagram / use case | Classes confirmed | Behaviour discovered → method |
|---|---|---|
| `seq-01-join-lab` (UC-12) | ParticipationService, Participation, Connection, TokenService | `findOrCreate`, `openConnection`, `closeOpenConnectionsOf(SUPERSEDED)`, `issueStudentToken` |
| `seq-02` (UC-13/15) | EventQueue, DeliveryWorker, EventFactory, Redactor, MonitoringEventMapper | `enqueue`, `nextBatch`, `acknowledge`, `redact`, `validate(window)`, `insertIgnoringDuplicates` |
| `seq-03` (UC-06/09/19) | LabSession, AttendanceService, AttendancePolicy | `endEarly`, `markAttendanceFinalized`, `finalise`, `classify` |
| `seq-04` (UC-16) | Connection (states), ExpiryService | `recordHeartbeat`, `getState(now, stale)`, `closeStaleBefore` |
| `seq-05` (UC-14) | FileSystemMonitor, FileStateStore | `scanNow`, `diff`, `snapshot`, `save` |
| `seq-06` (UC-18) | ExpiryService, LabSessionRepository | `runOnce`, `findEndedNotFinalized`, `closeAllForSession` |

Refinements caused by this step:
1. `StudentLabSession` split into Participation and Connection (UC-16).
2. `LabHistory` removed (no behaviour emerged).
3. `Clock` added (every time-driven operation needs `now`).
4. `DeliveryWorker` separated from `EventQueue`: storage and transmission change for different reasons.

## 3.5 Relationships

| Type | Relationships |
|---|---|
| **Super–sub (generalisation)** | User ← Teacher, Student; MonitoringEvent ← CommandEvent, FileEvent, AgentEvent; ShellAdapter ← BashShellAdapter, PowerShellAdapter (realisation); AttendancePolicy ← ThresholdAttendancePolicy, PresentAtEndPolicy (realisation) |
| **A-part-of (aggregation/composition)** | LabSession ◆ Participation (0..*); Participation ◆ Connection (1..*); Participation ◆ MonitoringEvent (0..*); LabSession ◆ AttendanceRecord (0..*); Teacher ◇ LabSession (0..*); MonitoringAgent ◆ {AgentConfig, Authenticator, SessionMonitor, CommandMonitor, FileSystemMonitor, EventQueue, DeliveryWorker, ShellProcess}; FileSystemMonitor ◆ FileStateStore |
| **Association** | Lab 1 — 0..* LabSession; Student 1 — 0..* Participation; Connection 1 — 0..* MonitoringEvent (source); AttendanceRecord 0..* → 1 Student; LabSession [usn] → 0..1 Participation (qualified) |
| **Dependency** | AttendanceRecord ⇢ AttendancePolicy («computed by»); ShellAdapterFactory ⇢ ShellAdapter («creates») |

## 3.6 Final classes: attributes and methods

Types use UML/JavaScript notation; `[0..1]` = optional. Full visibility and protocol discussion is in `04-oo-design.md` §4.5.

| Class | Attributes | Methods |
|---|---|---|
| User {abstract} | #loginId: String; #name: String; −passwordHash: String | +getId(): String {abstract}; +getRole(): Role {abstract}; +verifyPassword(plain: String): Boolean; +toClaims(): TokenClaims |
| Teacher | −teacherId: Integer; −teacherCode: String; −email: String [0..1] | +getId(); +getRole() |
| Student | −usn: String; −collegeEmail: String [0..1]; −active: Boolean = true | +getId(); +getRole(); +isActive(): Boolean |
| Lab | −labId: Integer; −labName: String | — |
| LabSession | −labSessionId: Integer; −startTime: DateTime; −endTime: DateTime; −cancelledAt, −endedAt, −attendanceFinalizedAt: DateTime [0..1] | +getState(now): LabSessionState; +isActiveAt(now): Boolean; +isEndingAt(now, warningSeconds): Boolean; +overlaps(other): Boolean; +endEarly(now): void; +cancel(now): void; +markAttendanceFinalized(now): void; +getWindow(): TimeInterval |
| Participation | −participationId: Integer; −firstJoinedAt: DateTime; −lastSeenAt: DateTime; −closedAt: DateTime [0..1] | +openConnection(client, now): Connection; +getOpenConnection(): Connection [0..1]; +connectedSeconds(window, countStale, staleSeconds): Integer; +close(now): void |
| Connection | −connectionId: Integer; −loginTime: DateTime; −logoutTime: DateTime [0..1]; −lastSeenAt: DateTime; −closeReason: CloseReason [0..1]; −client: ClientInfo | +getState(now, staleSeconds): ConnectionState; +recordHeartbeat(now): void; +close(reason, at): void; +isOpen(): Boolean; +getInterval(now): TimeInterval |
| MonitoringEvent {abstract} | −eventId: UUID; −seq: Integer; −occurredAt: DateTime; −receivedAt: DateTime | +getType(): EventType {abstract}; +validate(window): ValidationResult; #validatePayload(): ValidationResult {abstract}; +toTimelineEntry(): TimelineEntry {abstract} |
| CommandEvent | −command: String; −cwd: String; −exitCode: Integer [0..1]; −shell: ShellType; −historyId: Integer; −redacted: Boolean | (implements abstract methods) |
| FileEvent | −changeType: FileChangeType; −relativePath: String; −sizeBytes: Integer; −sha256: String; −content: String [0..1]; −truncated: Boolean; −binary: Boolean | (implements abstract methods) |
| AgentEvent | −kind: AgentEventKind; −detail: String | (implements abstract methods) |
| AttendanceRecord | −status: AttendanceStatus; −connectedSeconds: Integer; −firstJoinedAt, −lastSeenAt: DateTime [0..1]; −connectionCount: Integer; −policyId: String; −computedAt: DateTime | getters only (immutable) |
| AttendancePolicy «interface» | — | +classify(input: AttendanceInput): AttendanceStatus; +getPolicyId(): String |
| ThresholdAttendancePolicy | −presentPercent: Integer = 75; −lateMinutes: Integer = 10; −countStale: Boolean = false (defaults pending OD-01/OD-03) | implements AttendancePolicy |
| PresentAtEndPolicy | — | implements AttendancePolicy (legacy rule) |

Service, repository and agent classes are listed with full signatures in `diagrams/cls-backend-design.puml` and `diagrams/cls-agent-design.puml`.
