# Task 4: Object-Oriented Design (Unit IV)

"Original design" means the existing code audited in Phase 0 (`backend/server.js`, `frontend/src/App.jsx`, `scripts/*.sh`, `db/schema.sql`). "New design" means the proposed classes in `diagrams/cls-*.puml`.

## 4.1 Design axioms applied

| Axiom (Bahrami ch. 9) | Application |
|---|---|
| **Axiom 1: Independence.** Keep the independence of components | Each layer (routes → services → repositories) and each agent module can change without editing the others. Example: replacing flat-file logs with database storage touches only `EventRepository` |
| **Axiom 2: Information.** Minimise information content | Connection and LabSession *derive* their state from timestamps instead of storing status columns. Agent and backend share only the event envelope and REST contract, not file formats |

## 4.2 Corollaries: what we found and what we changed

All six corollaries are evaluated (faculty minimum: 4).

| # | Corollary | Found in original project (evidence) | Changed in new design |
|---|---|---|---|
| 1 | **Uncoupled design with less information content** | The backend reads the student's raw log files and the React app parses Bash's text markers `----- CONTENT START -----` (`App.jsx:233-281`, `track_files.sh:92-94`). Three tiers depend on one text format. `lab_sessions.is_active` and `active_lab_sessions.is_active` duplicate time-derived information | Structured `EventEnvelope` JSON is the only contract. Events are stored in DB tables, and the dashboard reads typed timelines. State is derived (`getState(now)`), not stored |
| 2 | **Single purpose** | `server.js` handles routing, authentication, SQL, file I/O, scheduling and attendance. `start_lab.sh` identifies the user, creates the session, generates the rcfile, polls and tracks | One responsibility per class: e.g. `ParticipationService` (join/heartbeat/leave), `AttendanceService` (attendance), `EventQueue` (persistence) vs `DeliveryWorker` (transmission) |
| 3 | **Large number of simpler classes** | 2 large units: `server.js` (435 lines) and `App.jsx` (604 lines, ~20 `useState`) | ~20 backend classes and ~17 agent classes; target ≤ 400 lines per file (NFR-MAIN-02). Frontend split into pages/components/hooks |
| 4 | **Strong mapping** (analysis ↔ design ↔ code) | Domain concepts invisible in code: "participation" doesn't exist; `student_lab_sessions.lab_id` points to the lab definition, not the occurrence (audit TD-32) | Each analysis class maps 1:1 to a design class and to a table (`06-data-design.md` §6.2). `Participation` is introduced explicitly; `LabSession` documented as the occurrence |
| 5 | **Standardisation** | Ad-hoc error bodies (`{error}`, `{error, details}`), inconsistent naming (`session_id` means `student_lab_id`), each route handles errors differently | One `ErrorHandler` with `{error, code, correlation_id}`. Consistent names (`labSessionId`, `participationId`, `connectionId`). Standard REST status codes; one event envelope schema |
| 6 | **Designing with inheritance** | No classes, so no inheritance, and duplicated logic instead (§4.6 P2). The team draft used inheritance for a UI concern (`getDashboardData` on Student) | Inheritance only for true "is-a" relationships with shared behaviour: `User`, `MonitoringEvent`. Interfaces + composition for variation: `ShellAdapter`, `AttendancePolicy` |

## 4.3 Coupling and cohesion analysis

Coupling types (weakest is best): data < stamp < control < common < content. Cohesion types (strongest is best): functional > sequential > communicational > procedural > temporal > logical > coincidental.

| Class / module | Before (existing) | After (new design) |
|---|---|---|
| **`server.js` → `LabSessionService`** | **Common coupling** (global `pool` and `JWT_SECRET` used by every handler). **Content coupling** with the frontend and scripts through the shared log file format. **Coincidental/logical cohesion**: unrelated endpoints in one file | `LabSessionService` has **data coupling** to its repositories (ids, value objects) and receives dependencies by constructor injection. **Functional cohesion**: only lab-occurrence lifecycle (start, schedule, cancel, end, current, next) |
| **`App` component (`App.jsx`) → `DashboardPage` + hooks** | **Control coupling** (`labActive` flag set locally and from polls, `App.jsx:22,107,208`); three pollers with duplicated fetch/401 logic. **Logical cohesion**: login form, timers, log parser and modal in one function | `usePolling` (one polling mechanism), `useAuth` (token lifecycle), `api/client.js` (HTTP + 401 handling), presentational components. Each has **functional cohesion**; components get **data coupling** via props |
| **`start_lab.sh` → `MonitoringAgent`** | **Content coupling**: writes another program's rcfile text including backend URL and session id (`start_lab.sh:88-99`). **Temporal cohesion**: things that happen "at start" grouped together | `MonitoringAgent` coordinates collaborators only through their public methods and status events (**data coupling**, Observer). **Sequential/functional cohesion** as a state machine |
| **`EventIngestionService`** (new) | — (logic absent; `/api/log-*` appended raw text) | **Data coupling** (token claims and envelopes in, `IngestResult` out). **Functional cohesion**: "accept a batch once". It does not know about HTTP or SQL text |
| **`ParticipationService`** (new) | Logic spread over `/api/start-session` (4 queries + path write) and `/api/end-session` | **Data coupling**; **functional cohesion** around one concept (a student's presence in a session). Transaction boundary is explicit |

## 4.4 Before/after class designs

Diagram sources: `diagrams/cls-before-after.puml`.

### (a) Too large: `server.js` (god module) → layered classes
- **Before:** one module with 16 endpoints, globals, SQL strings, file I/O and business rules (`cls-before-backend`).
- **After:** presentation classes (`AuthRoutes`, `LabRoutes`, `AgentRoutes`, `MonitoringRoutes`, `LegacyStudentRoutes`), services and repositories (`cls-after-backend`, full detail in `cls-backend-design.puml`). `server.js` remains as the entry point that wires and starts the app, so existing start commands do not change.
- **Justification:** every Phase 0 security defect in `server.js` (S1–S9) sat in this unit, and none could be tested in isolation.

### (b) Too tightly coupled to one meaning: `StudentLabSession` → `Participation` + `Connection`
- **Before:** one object stood for both "the student attended" and "one network login". Reconnecting produced either a second attendance-like row or the `409 Session already active` lockout (`server.js:348-351`).
- **After:** `Participation` (one per student per session, the attendance anchor) composed of `Connection`s (one per login, holding the heartbeat state). The grace period (C1) and attendance (FR-AT-01) become simple methods.

## 4.5 Visibility and protocols

UML notation: `+` public, `−` private, `#` protected, `~` package. In JavaScript, private members are `#field`/`#method()` (ES2022). Protected is convention-only (documented with `#` in UML; implemented as an underscore-prefixed method overridden by subclasses).

| Class | Public protocol (external) | Private/protected protocol (internal) | Reason |
|---|---|---|---|
| `User` | `getId()`, `getRole()`, `verifyPassword()`, `toClaims()` | `#loginId`, `#name` (protected, for subclasses); `−passwordHash` (private: never leaves the object) | The hash must not be serialisable by accident |
| `LabSession` | `getState`, `isActiveAt`, `isEndingAt`, `overlaps`, `endEarly`, `cancel`, `markAttendanceFinalized`, `getWindow` | All time fields private; mutation only via guarded methods | Enforces the state chart (prevents audit defect B5) |
| `Connection` | `getState`, `recordHeartbeat`, `close`, `isOpen`, `getInterval` | `−lastSeenAt`, `−logoutTime`, `−closeReason` | Closed connections cannot be reopened; reasons are always set |
| `MonitoringEvent` | `getType`, `validate`, `toTimelineEntry` | `#validatePayload()` (protected hook overridden by subclasses); identity fields private | `validate()` is a fixed algorithm (window + payload). Subclasses customise only the payload part |
| `EventQueue` | `enqueue`, `nextBatch`, `acknowledge`, `reject`, `pendingCount` | `−spoolPath`, `−ackOffset`, `−compact()` | The file format is hidden and can change |
| `MonitoringAgent` | `run()` | `−transition`, `−onSessionStatus`, `−shutdown`, all collaborators | Only the CLI entry calls the agent; the lifecycle stays internal |
| `TokenService` | `issueTeacherToken`, `issueStudentToken`, `verify` | `−secret`, TTL values | The secret never leaves the service (SEC-01) |
| Services generally | Use-case operations only | Injected repositories, `−assertNoOverlap()` etc. | Routes cannot bypass rules by calling repositories directly |

### Refined attributes and full operation notation (selected; complete lists in the diagrams)

```text
LabSession
  - labSessionId : Integer {readOnly}
  - startTime : DateTime
  - endTime : DateTime
  - cancelledAt : DateTime [0..1] = null
  - endedAt : DateTime [0..1] = null
  - attendanceFinalizedAt : DateTime [0..1] = null
  + getState(now : DateTime) : LabSessionState {query}
  + endEarly(now : DateTime) : void   «throws LAB_NOT_ACTIVE»
  + cancel(now : DateTime) : void     «throws LAB_NOT_SCHEDULED»

Connection
  - closeReason : CloseReason [0..1] = null
  + getState(now : DateTime, staleSeconds : Integer = 30) : ConnectionState {query}
  + close(reason : CloseReason, at : DateTime) : void «throws CONNECTION_CLOSED»

ParticipationService
  + joinLab(loginId : String, password : String, client : ClientInfo) : Promise<JoinResult>
        «throws INVALID_CREDENTIALS, NO_ACTIVE_LAB»
  + heartbeat(claims : TokenClaims) : Promise<SessionStatus>  «throws REVOKED»
  + leave(claims : TokenClaims, reason : CloseReason = STUDENT_EXIT) : Promise<void>

EventIngestionService
  + ingest(claims : TokenClaims, batch : EventEnvelope[1..100]) : Promise<IngestResult>

ThresholdAttendancePolicy
  - presentPercent : Integer = 75      {0..100, pending OD-01}
  - lateMinutes : Integer = 10         {>= 0, pending OD-01}
  - countStale : Boolean = false       {pending OD-03}
  + classify(input : AttendanceInput) : AttendanceStatus {query}

EventQueue
  + nextBatch(maxCount : Integer = 100, maxBytes : Integer = 524288) : Promise<EventEnvelope[0..*]>
```

Defaults come from SRS §2.13 and are injected from configuration, not hard-coded.

## 4.6 Design pitfalls found and fixed

| # | Pitfall | Evidence in original code | Fix in new design |
|---|---|---|---|
| **P1** | **God class / god module** | `backend/server.js`: 16 endpoints, auth, SQL, file I/O, rules (435 lines). `frontend/src/App.jsx`: one 604-line component | Layered classes (§4.4a); frontend pages/components/hooks; ≤ 400 lines per file |
| **P2** | **Duplicated logic** | (i) Active-window rule written twice in SQL: `server.js:274-276` (`/current-lab`) and `server.js:342` (`/start-session`). (ii) Time formatting duplicated: `App.jsx:141-145` and `App.jsx:158-160`. (iii) Three pollers repeat fetch + 401 logic (`App.jsx:76-133`) | (i) One rule: `LabSession.isActiveAt(now)` / `LabSessionRepository.findActiveAt(now)`. (ii) One `formatDuration(seconds)` helper. (iii) One `usePolling` hook + `api/client.js` |
| **P3** | **Exposed internals / trusting client data** | `session_id` from the request body becomes a filesystem path (`server.js:396, 413`, path traversal); identity from `whoami` (`start_lab.sh:18`); internal `error.message` returned to clients | Identity and session come only from the verified token (`TokenClaims`); no user input in paths; `ErrorHandler` returns codes only |
| **P4** | **Hard-coded constants / hidden configuration** | `lab_id = 1` (`server.js:226, 356`); fallback JWT secret (`server.js:17`); DB name hard-coded (`server.js:89-91`); 1-hour tracker limit (`track_files.sh:106`) | `Config` (validated at startup; fails without `JWT_SECRET`); lab definition is a parameter (OD-05); all timings in SRS §2.13 |
| **P5** | **Inappropriate inheritance / polymorphism for the wrong concern** (team draft) | Draft Task 1.5D: `User.getDashboardData()` overridden by `Student`. This implies a student dashboard (excluded, SRS X-2) and puts UI concerns in domain entities | Polymorphism moved to where behaviour truly varies: `MonitoringEvent.toTimelineEntry()`, `ShellAdapter.parseRecord()`, `AttendancePolicy.classify()`. `User` keeps only authentication behaviour |

## 4.7 SOLID analysis

| Principle | Where applied | Example |
|---|---|---|
| **S**ingle responsibility | Every service, repository and agent module | `EventQueue` stores; `DeliveryWorker` sends. They change for different reasons (file format vs network policy) |
| **O**pen/closed | Strategy and Adapter points | New attendance rule = new `AttendancePolicy` class; new shell (e.g. zsh) = new `ShellAdapter` + factory branch. `AttendanceService` and `CommandMonitor` are untouched |
| **L**iskov substitution | `MonitoringEvent` subclasses, `ShellAdapter` implementations | Any `MonitoringEvent` can go through `validate()` / `toTimelineEntry()`; any `ShellAdapter` returns a well-formed `CommandRecord` or `null`, never throws on unknown lines. Contract tests run against each implementation |
| **I**nterface segregation | `ShellAdapter` (3 methods), `AttendancePolicy` (2), `Clock` (1) | The agent's `CommandMonitor` depends only on `parseRecord`; the backend never sees agent interfaces |
| **D**ependency inversion | Services depend on repository/policy/clock abstractions passed in constructors | `AttendanceService(policy, …repos)`, `ExpiryService(clock, …)`. Tests inject a fake clock to cover stale/grace transitions without waiting |
