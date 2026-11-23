# 10. Pattern map (as built, `phase8-complete`)

This document maps each pattern from `05-patterns-architecture.md` to the code that implements it and to its tests. The class diagrams are:

- `diagrams/cls-backend-phase8-as-built.puml`;
- `diagrams/cls-agent-as-built.puml`.

## 10.1 The three required GoF patterns

| Pattern | Design (diagram) | Code | Clients | Tests |
|---|---|---|---|---|
| **Factory Method** (creational, parameterised) | `ShellAdapterFactory` (`pat-factory-method.puml`) | `agent/src/shell/index.js`: `ShellAdapterFactory.createFor({platform, preference})` | `MonitoringAgent` picks the shell from `--shell` / platform; the launchers pass `--shell bash` / `--shell powershell` | `agent/test/command-capture.test.js` (factory choice per platform and preference), `agent/test/launchers.test.js` |
| **Adapter** (structural) | `ShellAdapter` ← `BashShellAdapter`, `PowerShellAdapter` (`pat-adapter.puml`) | `agent/src/shell/index.js` + hooks `bash-hook.sh`, `powershell-hook.ps1`: `buildLaunchSpec()`, `parseRecord()` adapt each shell's hook output to one record format | `CommandMonitor`, `ShellProcess` | `agent/test/command-capture.test.js` (real Bash and PowerShell hooks where installed) |
| **Strategy** (behavioural) | `AttendancePolicy` ← `ThresholdAttendancePolicy`, `PresentAtEndPolicy` (`pat-strategy.puml`) | `backend/src/domain/attendance/*.js`. `AttendanceService` receives the policy (constructor injection; default `ThresholdAttendancePolicy` from `ATTENDANCE_*` settings) and stores `policy_id` with every frozen record | `AttendanceService.computeRecords` → `policy.classify(...)` | `backend/test/domain/attendance-policy.test.js`, `backend/test/services/attendance-compute.test.js`, `backend/test/db/phase8-lifecycle-attendance.test.js` |

`PresentAtEndPolicy` models the pre-Phase 8 rule ("present at the end of the latest lab"). Old occurrences (`created_by IS NULL`) still get that result through `AttendanceRepository.findPresentAtEndOfSession(lab_session_id)`, for the same occurrence that `GET /api/attendance` selected. The policy class itself is used only in its unit tests; this is deviation V8-3 in `phase-8-final.md`.

## 10.2 Supporting patterns

| Pattern | Code | Note |
|---|---|---|
| **Observer** | `agent/src/session-monitor.js` (`EventEmitter`: `status`, `clock`, `offline`, `revoked`) and `DeliveryWorker` (`revoked`); `MonitoringAgent` subscribes in `lifecycle.js` | As designed |
| **Template Method** (light) | `backend/src/domain/events/monitoring-event.js` `validate()` → `validatePayload()` in the three subclasses | **Deviation V8-4:** request-time validation of agent events uses `backend/src/validation/event-schema.js` (one function table per type, Phase 7). The domain event classes are unit-tested but not on the ingestion path |
| **Repository** | `backend/src/repositories/*.repository.js` | All SQL is parameterised (static check `test/static/sql-safety.test.js`) |
| **Layers** | routes → services → repositories → PostgreSQL; composition root `backend/src/app.js` | Request handlers never use synchronous I/O (`test/static/no-sync-io.test.js`, NFR-PERF-08) |
| **MVC (dashboard)** | Model: polled API state in `App.jsx`. View: `src/components/*.jsx`. Controller: event handlers in `App.jsx` and `LabControls`. Pure helpers in `src/lib/` | `frontend/test/lib.test.js` |
| **Module singleton** | `Database` pool and `Config` per process | Not counted as a design pattern (05 §5.4) |
| **Durable queue / idempotent receiver** | `agent/src/event-queue.js` (fsync'ed spool, ack log) + `ON CONFLICT (event_id) DO NOTHING` in `EventRepository` | At-least-once delivery, stored exactly once (NFR-REL-02) |
| **Advisory-lock critical sections** | `LabSessionRepository.insertOccurrenceChecked` (key 74001235: no overlapping labs); `ParticipationRepository.lockStudent` (namespace 74001236 + `hashtext(usn)`: one participation per student) | Concurrency tests in `phase8-lifecycle-attendance.test.js` (4 concurrent starts, 20 concurrent logins) |
