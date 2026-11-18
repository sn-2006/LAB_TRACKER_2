# Task 1: Object Basics and Project Overview (Unit I)

Status: Phase 2 design, 2026-11-18. **[E]** = exists in the current code; **[P]** = proposed design (implemented from Phase 3 onward).
Diagram sources: `docs/design/diagrams/`.

## 1.1 Project overview

**Lab Tracker** (LAB_TRACKER2, "Lab Monitor Pro") helps a teacher run a programming lab over the college Wi-Fi. The teacher's laptop runs a React dashboard, a Node.js/Express backend and a PostgreSQL database **[E]**. Each student starts a launcher on their own laptop. Today this is a Bash script **[E]**; in the upgrade it starts a Student Monitoring Agent **[P]**. The agent authenticates the student, opens a monitored shell in the lab workspace, and reports the commands the student types and the files they create, change or delete. The teacher sees who is connected and what they are doing, ends the lab, and gets attendance.

- **Problem solved:** lab teachers can't see, in one place and reliably, who attended a lab and what work each student did in the terminal and the lab files. The current version works only on macOS and has security and data-integrity defects (`docs/audit/`).
- **Users:** Teacher (dashboard), Student (launcher + agent; no student dashboard), Administrator (setup, credentials).
- **Main features:** teacher login; start, schedule, cancel and end labs **[E]**; student authentication **[P]**; command and file monitoring **[E→P]**; reliable event delivery **[P]**; reconnection with a grace period **[P]**; attendance with present/late/partial/absent **[P]**; history and student search **[P]**.

## 1.2 Main objects grouped into classes (state and behaviour)

The objects come from the real system: rows of the existing tables, the running agent, and the backend services.

| Class | Real objects it groups | State (key attributes) | Behaviour (key methods) | Status |
|---|---|---|---|---|
| `User` (abstract) | anyone who logs in | loginId, name, passwordHash | verifyPassword(), getRole(), toClaims() | [P] (tables exist) |
| `Teacher` | rows of `teachers` | teacherId, teacherCode, email | getRole() | [E] table / [P] class |
| `Student` | rows of `students` | usn, collegeEmail, active | isActive(), getRole() | [E] table / [P] class |
| `Lab` | rows of `lab_sessions` ("OS Lab") | labId, labName | — | [E] |
| `LabSession` | rows of `active_lab_sessions` (one lab occurrence) | startTime, endTime, cancelledAt, endedAt, attendanceFinalizedAt | getState(), isActiveAt(), endEarly(), cancel(), overlaps() | [E] table / [P] class |
| `Participation` | "Asha attended lab 42" | firstJoinedAt, lastSeenAt, closedAt | openConnection(), connectedSeconds(), close() | [P] |
| `Connection` | rows of `student_lab_sessions` (one agent login) | loginTime, logoutTime, lastSeenAt, closeReason | getState(), recordHeartbeat(), close() | [E] table / [P] class |
| `MonitoringEvent` (abstract) and `CommandEvent`, `FileEvent`, `AgentEvent` | each command typed, each file change, agent start/stop/gap | eventId, seq, occurredAt, + type-specific | validate(), toTimelineEntry() | [P] (tables `activity_logs`, `file_snapshots` exist, unused) |
| `AttendanceRecord` | the frozen attendance line of a student for a lab | status, connectedSeconds, policyId | — (value holder) | [P] |
| `AttendancePolicy` / `ThresholdAttendancePolicy` | the attendance rule | presentPercent, lateMinutes, countStale | classify() | [P] |
| `MonitoringAgent` | the agent process on a student laptop | state, config, session | run(), shutdown() | [P] |
| `EventQueue` | the agent's durable on-disk queue | spoolPath, ackOffset | enqueue(), nextBatch(), acknowledge() | [P] |
| `ShellAdapter` + `BashShellAdapter`, `PowerShellAdapter` | the hooked shell for each platform | hookScriptPath | buildLaunchSpec(), parseRecord() | [P] |
| `ParticipationService`, `EventIngestionService`, `AttendanceService`, `LabSessionService`, `ExpiryService` | backend use-case logic | injected repositories, config | joinLab(), ingest(), finalise(), endEarly(), runOnce() | [P] (logic exists inline in `server.js` [E]) |

The complete attribute and method lists, with types and visibility, are in `03-oo-analysis.md` §3.6 and `04-oo-design.md` §4.5.

### Reconciliation with the team's earlier draft (case-study document, Task 1.2)

| Draft class | Decision | Reason |
|---|---|---|
| User, Teacher, Student | **Kept** | Both tables share login ID, name and password, so generalisation is real |
| LabSession | **Kept**; now explicitly the *occurrence* (`active_lab_sessions`), with `Lab` added for the definition (`lab_sessions`) | Strong mapping to the existing schema (Corollary 4) |
| StudentLabSession | **Refined into Participation + Connection** | Reconnection (UC-16) shows that one row cannot mean both "attended" and "one login" (`04-oo-design.md` §4.4) |
| AttendanceRecord (markPresent/markAbsent) | **Kept as a value object**; classification moved to `AttendancePolicy` | Rules are configurable and pending (OD-01) → Strategy |
| CommandLog, FileLog | **Renamed and generalised** to `CommandEvent`, `FileEvent` under `MonitoringEvent` | Shared identity, sequence, timestamps and validation; polymorphic display |
| LabHistory | **Dropped as a class**; history is a query (`HistoryService`) over ended `LabSession`s and `AttendanceRecord`s | It has no state of its own (Corollary 1, less information content) |
| `getDashboardData()` polymorphism on User | **Replaced** | A student dashboard is explicitly excluded (SRS X-2). See design pitfall P5 |

## 1.3 CRC cards

| CRC 1 | **LabSession** (entity) |
|---|---|
| Responsibilities | Know its time window, cancellation and early end; derive its state (scheduled / active / ended / cancelled); refuse illegal transitions (cancel an active session, end a scheduled one); detect overlap with another session; remember when attendance was finalised |
| Collaborators | Teacher (creator), Lab, Participation, AttendanceRecord |

| CRC 2 | **Participation** (entity) |
|---|---|
| Responsibilities | Represent one student's attendance in one LabSession; open a new Connection on (re)login; know the open connection; compute connected seconds from its connections |
| Collaborators | Student, LabSession, Connection, MonitoringEvent |

| CRC 3 | **Connection** (entity) |
|---|---|
| Responsibilities | Record one agent login (client platform, host, version); record heartbeats; derive ACTIVE/STALE/CLOSED from lastSeenAt; close with a reason; provide its time interval |
| Collaborators | Participation, MonitoringEvent (as source) |

| CRC 4 | **ParticipationService** (control, backend) |
|---|---|
| Responsibilities | Authenticate the student; check that a LabSession is active; find or create the Participation; supersede an older open Connection; issue the student token; answer heartbeats with the session status |
| Collaborators | AuthService, LabSessionRepository, ParticipationRepository, TokenService, Clock |

| CRC 5 | **EventIngestionService** (control, backend) |
|---|---|
| Responsibilities | Accept a batch from an authenticated agent; map envelopes to MonitoringEvent objects; validate each against the session window; store new events once and report duplicates and rejections |
| Collaborators | MonitoringEventMapper, MonitoringEvent, EventRepository, ParticipationRepository |

| CRC 6 | **AttendanceService** (control, backend) |
|---|---|
| Responsibilities | Build the roster; compute connected time from participations; ask the policy for a status; return provisional attendance; freeze final attendance when a session ends |
| Collaborators | AttendancePolicy, ParticipationRepository, StudentRepository, AttendanceRepository, LabSession |

| CRC 7 | **MonitoringAgent** (control, student laptop) |
|---|---|
| Responsibilities | Drive the agent lifecycle (config check → authenticate → monitor → stop); start and stop monitors; spawn and terminate the student shell; react to session-status changes; flush the queue on exit |
| Collaborators | AgentConfig, Authenticator, SessionMonitor, CommandMonitor, FileSystemMonitor, EventQueue, DeliveryWorker, ShellAdapterFactory, ShellProcess |

| CRC 8 | **EventQueue** (entity/boundary, student laptop) |
|---|---|
| Responsibilities | Persist captured events before sending; hand out batches within size limits; forget acknowledged events; keep rejected ones for diagnostics; compact the spool |
| Collaborators | EventFactory (producer via monitors), DeliveryWorker (consumer) |

## 1.4 Collaboration walkthrough: "Student joins a lab and participation is recorded" (UC-12)

Diagram: `diagrams/comm-join-collaboration.puml` (communication style); full detail in `diagrams/seq-01-join-lab.puml`.

| # | Sender → receiver | Message | What it achieves (CRC responsibility) |
|---|---|---|---|
| 1 | MonitoringAgent → Authenticator | `authenticate("asha")` | Agent delegates credential entry; the password is never stored |
| 2 | Authenticator → ParticipationService (via ApiClient, HTTP) | `joinLab(loginId, password, client)` | One request carries the whole join |
| 3 | ParticipationService → AuthService | `authenticateStudent(...)` | bcrypt check; rejects inactive students |
| 4 | ParticipationService → LabSession `s42` | `isActiveAt(now)` | The session decides whether it is active (time-driven); if not, the join is rejected with the next start time |
| 5 | ParticipationService → Participation `p7` | `findOrCreate` + `openConnection(client, now)` | First join creates p7; a re-join reuses it (no 409) |
| 5.1 | Participation → Connection `c12` | «create» | New login row; any older open connection is superseded |
| 6 | ParticipationService → TokenService | `issueStudentToken(student, c12, s42, grace)` | Token bound to this connection, valid until lab end + grace |
| 7 | MonitoringAgent → FileSystemMonitor | `start()` | Baseline scan (first join) or resume from saved state (re-join) |

Outcome: one Participation per (student, session), one open Connection, and a token that ties every later event to them. If step 4 fails, steps 5–7 don't happen and the student sees the reason.

## 1.5 Object-oriented concepts in Lab Tracker

### A. Encapsulation and information hiding

*Existing code (evidence of the problem):* `backend/server.js` keeps all state in module globals (`pool`, `JWT_SECRET`) and every route writes SQL directly. A lab session is a bare row, so any route can set `end_time` to anything; that is how `/api/end-lab` can store `end_time < start_time` (audit B5).

*Proposed:* `LabSession` owns its state behind private fields. Only its methods can change it, and they enforce the state chart (`diagrams/stm-lab-session.puml`).

```js
// backend/src/domain/lab-session.js  [P] — design sketch
class LabSession {
  #id; #startTime; #endTime; #cancelledAt = null; #endedAt = null; #attendanceFinalizedAt = null;

  getState(now) {
    if (this.#cancelledAt) return 'CANCELLED';
    if (now < this.#startTime) return 'SCHEDULED';
    if (now < this.#endTime) return 'ACTIVE';
    return 'ENDED';
  }
  endEarly(now) {
    if (this.getState(now) !== 'ACTIVE') throw new DomainError('LAB_NOT_ACTIVE');
    this.#endTime = now; this.#endedAt = now;
  }
  cancel(now) {
    if (this.getState(now) !== 'SCHEDULED') throw new DomainError('LAB_NOT_SCHEDULED');
    this.#cancelledAt = now;                 // start/end unchanged (FR-LM-07)
  }
}
```

**Information hiding:** `ParticipationRepository` exposes `findOrCreate(labSessionId, usn, now, tx)` but hides the SQL (`INSERT … ON CONFLICT (lab_session_id, usn) DO UPDATE … RETURNING`). On the agent, `EventQueue` hides the spool file format (JSONL plus an ack offset); `DeliveryWorker` only sees `nextBatch()` and `acknowledge()`. Either format can change without touching callers.

### B. Class hierarchy (generalisation)

1. `User` ← `Teacher`, `Student`. Both existing tables have `login_id` and `name`, and both will have a password hash. `User` holds `verifyPassword()` and `toClaims()`. Each subclass supplies `getId()` (teacher_id vs usn) and `getRole()`.
2. `MonitoringEvent` ← `CommandEvent`, `FileEvent`, `AgentEvent`. Each event shares `eventId` (idempotency key), `seq`, `occurredAt`, `receivedAt` and the session-window validation.

Both hierarchies are true "is-a" relationships (Corollary 6) and mirror existing tables (`docs/design/06-data-design.md` §6.3).

### C. Polymorphism

The same message produces class-specific behaviour, in three places where the project really needs it:

```js
// Dashboard timeline: one loop, three event kinds  [P]
const entries = events.map(e => e.toTimelineEntry());   // CommandEvent | FileEvent | AgentEvent

class CommandEvent extends MonitoringEvent {
  toTimelineEntry() { return { at: this.occurredAt, icon: 'terminal', text: this.command, exit: this.exitCode }; }
  validatePayload() { return this.command.length <= 8192 ? ok() : fail('COMMAND_TOO_LONG'); }
}
class FileEvent extends MonitoringEvent {
  toTimelineEntry() { return { at: this.occurredAt, icon: 'file', text: `${this.changeType} ${this.relativePath}` }; }
  validatePayload() { return isRelativeSafe(this.relativePath) ? ok() : fail('PATH_OUTSIDE_WORKSPACE'); }
}
```

- `ShellAdapter.parseRecord(line)`: Bash and PowerShell adapters decode different hook formats.
- `AttendancePolicy.classify(input)`: threshold rule or the legacy present-at-end rule.

### D. Aggregation and composition

| Relationship | Kind | Justification |
|---|---|---|
| `LabSession` ◆— `Participation` | Composition | A participation is meaningless without its session; it is created only inside a session and deleted with it |
| `Participation` ◆— `Connection` (1..*) | Composition | A connection is one login *of* a participation; it has no meaning alone |
| `Participation` ◆— `MonitoringEvent` | Composition | Events belong to exactly one participation |
| `LabSession` ◆— `AttendanceRecord` | Composition | Frozen per session |
| `MonitoringAgent` ◆— monitors, queue, shell process | Composition | Created and destroyed with the agent process |
| `Teacher` ◇— `LabSession` | Aggregation | The teacher manages sessions, but sessions (and their history) outlive a teacher account being deactivated |
