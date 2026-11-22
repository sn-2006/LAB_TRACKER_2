# Design Traceability (class and operation level)

Extends `docs/requirements/08-traceability-matrix.md`. The component codes in that matrix are refined here into classes.

> **Phase 3 status (2026-11-18):** the backend is layered as in `diagrams/cls-backend-phase3-as-built.puml`. The domain classes in `backend/src/domain/` are implemented and unit-tested, but not yet wired into requests. Transitional components and deviations V1–V9 are listed in `docs/implementation/phase-3-refactoring-log.md` §5.
>
> **Phase 4 status (2026-11-19):** security classes implemented: `TokenService` (HS256, role/iss/aud), `AuthMiddleware.requireRole` (`createRequireRole`), `AuthService.loginTeacher` now uses the domain `Teacher.verifyPassword(plain, hasher)` with `BcryptPasswordHasher` (first domain class wired into a request), `LoginRateLimiter`, central `ErrorHandler`, `SessionLogFiles` with path confinement, `MigrationRunner` (FR-AD-01). Defect → requirement → fix → test mapping and deviations V4-1…V4-15: `docs/implementation/phase-4-security-log.md`.

> **Phase 8 status (2026-11-22, `phase8-complete`):** as built in `diagrams/cls-backend-phase8-as-built.puml` and `diagrams/cls-agent-as-built.puml`; pattern locations in `10-pattern-map.md`. `HistoryService` is realised by `LabSessionService.listOccurrences/getById`, `AttendanceService.getStudentHistory` and `StudentRepository.search` (V8-1). Requirement-level evidence: `docs/requirements/08-traceability-matrix.md` §8.5; deviations V8-1…V8-6: `docs/implementation/phase-8-final.md` §6.

## 8.1 SRS component → design classes

| SRS component | Design classes |
|---|---|
| BE-CFG | Config |
| BE-AUTH | AuthService, TokenService, AuthMiddleware, TeacherRepository, StudentRepository, User/Teacher/Student |
| BE-LAB | LabSessionService, LabSession, Lab, LabSessionRepository, LabRoutes |
| BE-PART | ParticipationService, Participation, Connection, ParticipationRepository, AgentRoutes |
| BE-ING | EventIngestionService, MonitoringEventMapper, MonitoringEvent (+3 subclasses), EventRepository |
| BE-EXP | ExpiryService, Clock |
| BE-ATT | AttendanceService, AttendancePolicy, ThresholdAttendancePolicy, PresentAtEndPolicy, AttendanceRecord, AttendanceRepository |
| BE-MON | MonitoringQueryService, MonitoringRoutes |
| BE-HIST | HistoryService, HistoryRoutes |
| BE-MIG / BE-ADM | migration runner and admin CLIs (procedural scripts; outside the class model) |
| BE-LEG | LegacyStudentRoutes |
| BE-SEC | AuthMiddleware, ErrorHandler, validate/rate-limit middleware |
| AG-LIFE | MonitoringAgent, AgentConfig, AgentState (enum; `stm-agent-lifecycle.puml`) |
| AG-AUTH | Authenticator, AgentSession |
| AG-COMM | ApiClient |
| AG-SESS | SessionMonitor |
| AG-EVT | EventFactory |
| AG-Q | EventQueue, DeliveryWorker |
| AG-CMD / AG-RED | CommandMonitor, Redactor |
| AG-FS | FileSystemMonitor, FileStateStore |
| AG-SHELL | ShellAdapter, BashShellAdapter, PowerShellAdapter, ShellAdapterFactory, ShellProcess |
| LN | launcher scripts (outside the class model) |
| FE-* | React views/hooks/ApiClient (MVC, `05-patterns-architecture.md` §5.5) |

## 8.2 Operation → requirement

| Operation | Requirements |
|---|---|
| AuthService.loginTeacher | FR-TA-01, FR-TA-02, FR-TA-06, SEC-02, SEC-08 |
| AuthService.authenticateStudent | FR-SA-04, SEC-02 |
| TokenService.issueStudentToken / verify | FR-ED-10, SEC-03, SEC-04 |
| AuthMiddleware.requireRole | FR-TA-03, SEC-03, PRIV-07 |
| LabSessionService.startNow / schedule | FR-LM-01, FR-LM-02, FR-LM-03, FR-LM-08, FR-LM-09 |
| LabSessionService.assertNoOverlap, LabSession.overlaps | FR-LM-03 |
| LabSession.getState / isActiveAt | FR-LM-04, FR-SA-05 |
| LabSession.isEndingAt | FR-PC-10 |
| LabSession.endEarly, LabSessionService.endEarly | FR-LM-06, FR-PC-10 |
| LabSession.cancel, LabSessionService.cancel | FR-LM-07 |
| ParticipationService.joinLab | FR-SA-04, FR-SA-05, FR-PC-01..04, NFR-REL-08 |
| ParticipationRepository.findOrCreate / closeOpenConnectionsOf | FR-PC-01, FR-PC-03, FR-PC-04 |
| ParticipationService.heartbeat, Connection.recordHeartbeat | FR-PC-05, FR-PC-07, FR-ED-07 |
| Connection.getState | FR-PC-06, FR-TM-02 |
| ExpiryService.runOnce, ParticipationRepository.closeStaleBefore | FR-PC-08, FR-PC-09, NFR-REL-07 |
| ParticipationRepository.closeAllForSession | FR-PC-10, FR-LM-06 |
| ParticipationService.leave | FR-SA-09, FR-PC-13 |
| EventIngestionService.ingest | FR-ED-04..07, FR-ED-09, SEC-05, SEC-10 |
| MonitoringEvent.validate / validatePayload | FR-ED-06, PRIV-01, PRIV-02 |
| EventRepository.insertIgnoringDuplicates | FR-ED-04, FR-ED-08, NFR-REL-02 |
| MonitoringQueryService.getTimeline, MonitoringEvent.toTimelineEntry | FR-TM-03..06, NFR-PERF-05 |
| AttendanceService.computeProvisional / finalise, Participation.connectedSeconds | FR-AT-01..07 |
| AttendancePolicy.classify (Threshold, PresentAtEnd) | FR-AT-02, FR-AT-03, OD-01, OD-03 |
| HistoryService.* | FR-HI-01..04 |
| Config.load / validate | FR-AD-05, SEC-01, NFR-MAIN-04 |
| MonitoringAgent.run / transition / shutdown | FR-SA-01, FR-SA-06, FR-SA-09, FR-PC-11, FR-PC-12 |
| AgentConfig.assertWorkspaceAllowed | FR-SA-07, FR-SA-08, PRIV-02 |
| Authenticator.authenticate / promptHidden | FR-SA-03, PRIV-05, CP-12 |
| SessionMonitor.tick | FR-PC-05, FR-PC-11, FR-ED-07 |
| EventFactory.create* | FR-ED-01 |
| EventQueue.enqueue / nextBatch / acknowledge / reject | FR-ED-02, FR-ED-09, FR-ED-11, NFR-REL-01, NFR-REL-03 |
| DeliveryWorker.deliverOnce / nextDelay / flush | FR-ED-03, FR-ED-10, FR-SA-09, NFR-REL-05 |
| CommandMonitor.onLine, ShellAdapter.parseRecord | FR-CM-01..03, FR-CM-06, FR-CM-07, CP-02, CP-03 |
| Redactor.redact | FR-CM-05, PRIV-04 |
| ShellAdapter.buildLaunchSpec, ShellAdapterFactory.createFor | FR-SA-07, CP-01..04, CP-09 |
| ShellProcess.terminateTree | FR-PC-11, CP-07 |
| FileSystemMonitor.scanNow / diff | FR-FM-01..03, FR-FM-06..09, CP-05, CP-06, CP-08 |
| FileStateStore.load / save | FR-FM-04, FR-FM-05, NFR-REL-03 |

## 8.3 Diagram → use cases and requirements

| Diagram | Use cases | Key requirements |
|---|---|---|
| uc-use-case | UC-01..21 | all FR groups |
| cls-domain | — | FR-PC, FR-ED, FR-AT, FR-LM |
| cls-backend-design | UC-01..12, 15, 18..20 | FR-TA, LM, PC, ED, TM, AT, HI, AD, LG |
| cls-agent-design | UC-12..17 | FR-SA, CM, FM, ED, PC-11/12 |
| obj-active-lab-snapshot | UC-07, UC-16 | FR-PC-06..09, FR-AT-03 |
| comm-join-collaboration | UC-12 | FR-SA-04/05, FR-PC-01..04 |
| seq-01-join-lab | UC-12 | FR-SA-01..09, FR-PC-01..04 |
| seq-02-command-capture-delivery | UC-13, UC-15 | FR-CM-01..07, FR-ED-01..11 |
| seq-03-end-lab-attendance | UC-06, UC-09, UC-19 | FR-LM-06, FR-PC-10/11, FR-AT-01..06 |
| seq-04-reconnect | UC-16 | FR-PC-03, FR-PC-06..09, FR-PC-12, FR-FM-05 |
| seq-05-file-detection | UC-14 | FR-FM-01..09 |
| seq-06-expiry | UC-18, UC-19 | FR-LM-04, FR-PC-08..10, FR-AT-05 |
| stm-lab-session | UC-03..06, UC-18 | FR-LM-01..07, FR-PC-10, FR-AT-05 |
| stm-connection | UC-12, UC-16, UC-17, UC-18 | FR-PC-02..13 |
| stm-agent-lifecycle | UC-12, UC-16, UC-17 | FR-SA-05/09, FR-PC-11/12 |
| act-main-workflow | UC-01, 03, 04, 06, 07, 09, 12..19 | end-to-end |
| act-attendance-computation | UC-19 | FR-AT-01..07 |
| cmp-layered-architecture | — | NFR-MAIN-01, CON-02/05 |
| dep-two-laptop-lan | — | CON-01, CON-04, DEMO-01, CP-11 |
| er-as-is / er-to-be | — | FR-AD-01, FR-ED-08, FR-PC-01/02, FR-AT-05 |
| pat-factory-method / pat-adapter | UC-12, UC-13 | CP-01..04, FR-CM-01..03 |
| pat-strategy | UC-09, UC-19 | FR-AT-02, OD-01 |
