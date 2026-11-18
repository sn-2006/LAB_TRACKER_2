# Task 2: UML Modelling (Unit II)

All diagrams are PlantUML sources in `docs/design/diagrams/`. They render with any PlantUML tool (CLI, VS Code extension, plantuml.com); export PNG/SVG for the PDF report. Names of classes, operations, states and use cases are identical across diagrams, the SRS and this document (checked in `09-validation-report.md`).

## 2.1 Use-case diagram: `uc-use-case.puml`

- **Actors:** Teacher, Student, Administrator, System Clock (time actor).
- **Use cases:** 21 (UC-01..UC-21, identical to SRS `04-use-cases.md`) plus the included *Authenticate Student*. Each is tagged as existing or new.
- **Relationships:** «include» UC-12→Authenticate Student, UC-13/UC-14→UC-15, UC-06/UC-18→UC-19. «extend» UC-16→UC-12 (participation exists), UC-08→UC-07 (teacher selects a student), UC-05→UC-04.
- **Justification:**
  - *Deliver Monitoring Events* is an included use case because two student use cases share the same reliable-delivery behaviour.
  - *Reconnect* extends *Join* because it is Join with an alternative course that resumes an existing participation.
  - The System Clock is an actor because expiry and finalisation happen without any human trigger.
- *Faculty minimum (≥5 use cases, ≥1 include/extend):* met.

## 2.2 Class diagram: `cls-domain.puml` (analysis/domain), `cls-backend-design.puml`, `cls-agent-design.puml` (design)

- **Domain diagram:** 17 classes/interfaces + 6 enumerations.
  - **Multiplicity and role names** on every association (e.g. `Teacher "creator 1" o-- "createdSessions 0..*" LabSession`).
  - **Generalisation:** `User ← Teacher, Student`; `MonitoringEvent ← CommandEvent, FileEvent, AgentEvent`; interface realisation `AttendancePolicy ← ThresholdAttendancePolicy, PresentAtEndPolicy`.
  - **Composition:** LabSession ◆ Participation ◆ Connection; Participation ◆ MonitoringEvent; LabSession ◆ AttendanceRecord. **Aggregation:** Teacher ◇ LabSession.
  - **Qualifier (used because it is genuinely meaningful):** `LabSession [usn] → Participation 0..1`, which is exactly the database rule `UNIQUE (lab_session_id, usn)`. It is drawn as a note so the source renders on every PlantUML version.
  - No association class, OR-association or n-ary association: none is genuinely needed. The (student, session) pair already has its own class, Participation, with identity and behaviour.
- **Design diagrams:** full visibility and operation signatures per layer (backend) and per module (agent). They are discussed in `04-oo-design.md`.
- *Faculty minimum (≥6 classes, multiplicity, roles, ≥1 aggregation/composition, ≥1 generalisation):* met.

## 2.3 Object diagram: `obj-active-lab-snapshot.puml`

A realistic snapshot at 10:42 during lab occurrence `s42` (10:00–12:00, OS Lab), with fictional students:

| Student | Snapshot state |
|---|---|
| Asha | Exited once at 10:20 (`c11`, `STUDENT_EXIT`) and rejoined (`c12`, active). Same participation `p7`, as the reconnect requirement demands. One command event and one file event are linked to `c12` |
| Ravi | Wi-Fi dropped 55 s ago, so `c13` is **STALE** but not closed (grace 300 s, correction C1) |
| Kiran | No participation; will become ABSENT at finalisation |

The policy object shows the pending thresholds. This snapshot exercises exactly the states defined in `stm-connection.puml`.

## 2.4 Sequence diagrams

| File | Scenario | Why it is included |
|---|---|---|
| `seq-01-join-lab.puml` | **Student joins a lab** (faculty sequence 1): prerequisites → authentication → active-session check (alt: rejected) → transactional participation/connection creation → token → monitoring start → shell | Core entry point. Shows supersede and find-or-create |
| `seq-03-end-lab-attendance.puml` | **Teacher ends a session and views attendance** (faculty sequence 2): guard on state → close connections → policy-based finalisation → agents learn "ended" at next heartbeat → attendance view | Main teacher scenario. Shows Strategy in action |
| `seq-02-command-capture-delivery.puml` | Command capture → durable queue → batch delivery → idempotent storage (alt: retry, revoked) | Shows the reliability design (no loss, no duplicates) |
| `seq-04-reconnect.puml` | Wi-Fi loss; Flow A resumes within the grace period, Flow B after grace or relaunch | Shows correction C1 exactly |
| `seq-05-file-detection.puml` | Watch hint + periodic scan → diff → bounded content → queue | Replaces the defective macOS-only tracker |
| `seq-06-expiry.puml` | Clock-driven closing of stale connections and finalisation of ended sessions | Server-authoritative expiry |

Six diagrams, each with a distinct responsibility. There is no duplicate "teacher starts lab" diagram, because that flow is a single call already covered by the activity diagram.

## 2.5 State-chart diagrams

| File | Object | Notes |
|---|---|---|
| `stm-lab-session.puml` (**required**) | LabSession | SCHEDULED → ACTIVE {RUNNING → ENDING} → ENDED {AWAITING_FINALISATION → FINALISED}; SCHEDULED → CANCELLED. Time-driven transitions guarded by `now`; teacher-driven `cancel`/`endEarly`; entry/do/exit actions |
| `stm-connection.puml` | Connection | ACTIVE ⇄ STALE → CLOSED with the grace period; close reasons as transition actions |
| `stm-agent-lifecycle.puml` | MonitoringAgent | CONFIG_CHECK → AUTHENTICATING → MONITORING ⇄ OFFLINE → ENDING → STOPPING → EXITED |

**Design decision:** LabSession and Connection states are *derived* from timestamps (`getState(now)`), not stored as status columns. A stored status would duplicate information the timestamps already hold (Corollary 1), and the existing time-driven design (`/api/current-lab` compares `NOW()` with the start and end times) already works this way.

## 2.6 Activity diagrams

| File | Workflow |
|---|---|
| `act-main-workflow.puml` (**required**) | Swimlanes Teacher / Backend / Student / Agent: login → start or schedule → student launch and auth (decision) → fork {student works, agent captures and delivers, teacher monitors} → end by teacher or by time (decision) → close → finalise → view attendance |
| `act-attendance-computation.puml` | The attendance algorithm: roster loop, interval clip and merge, stale handling (OD-03), threshold decisions (OD-01) |

## 2.7 Further structural diagrams

| File | Diagram |
|---|---|
| `cmp-layered-architecture.puml` | Component diagram with layers and dependency direction (Task 5 architecture) |
| `dep-two-laptop-lan.puml` | Deployment: Laptop 1 (teacher/server: browser, Node.js backend, PostgreSQL, firewall rule) and Laptop 2..N (student: Node.js agent, Bash/PowerShell hook, workspace, agent data dir), connected through one Wi-Fi access point. HTTP/JSON on TCP 3001 |
| `er-as-is.puml`, `er-to-be.puml` | Database ER diagrams (`06-data-design.md`) |
| `comm-join-collaboration.puml` | Collaboration for the CRC walkthrough (Task 1) |
| `cls-before-after.puml` | Before/after class designs (Task 4) |
| `cls-backend-phase3-as-built.puml` | As-built backend after the Phase 3 refactor, with «transitional» components (`docs/implementation/phase-3-refactoring-log.md` §5) |
| `pat-*.puml` | Before/after diagrams for each design pattern (Task 5) |
