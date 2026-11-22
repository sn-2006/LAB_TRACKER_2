# 8. Requirements Traceability Matrix

## 8.1 Legend

**Planned design components** (refined into classes in Phase 2):

| Code | Component | Location (planned) |
|---|---|---|
| BE-CFG | Configuration & startup validation | `backend/src/config.js` |
| BE-AUTH | Auth service + role middleware | `backend/src/services/auth.service.js`, `src/middleware/auth.js` |
| BE-LAB | Lab occurrence service | `backend/src/services/lab-session.service.js` |
| BE-PART | Participation & connection service | `backend/src/services/participation.service.js` |
| BE-ING | Event ingestion service | `backend/src/services/event-ingestion.service.js` |
| BE-EXP | Expiry (reaper) service | `backend/src/services/expiry.service.js` |
| BE-ATT | Attendance service | `backend/src/services/attendance.service.js` |
| BE-HIST | History & student registry queries | `backend/src/routes/{history,students}.routes.js` |
| BE-MON | Monitoring query service (dashboard) | `backend/src/services/monitoring.service.js` |
| BE-MIG | Migration runner + migrations | `backend/src/db/migrate.js`, `backend/migrations/` |
| BE-ADM | Admin CLIs | `backend/scripts/*.js` |
| BE-LEG | Legacy route module | `backend/src/routes/legacy-student.routes.js` |
| BE-SEC | Cross-cutting security middleware | `backend/src/middleware/{rate-limit,validate,error-handler}.js` |
| AG-AUTH / AG-SESS / AG-CMD / AG-FS / AG-EVT / AG-Q / AG-COMM / AG-LIFE / AG-SHELL / AG-RED | Agent modules | `agent/src/…` (see agent design §1) |
| LN | Launchers | `scripts/start_lab.sh`, `scripts/start_lab.ps1`, `scripts/start_lab.cmd` |
| FE-AUTH / FE-DASH / FE-MODAL / FE-ATT / FE-HIST | Dashboard parts | `frontend/src/…` |

**Implementation phase** (programme numbering): P3 safety net & refactor · P4 security · P5 DB migrations · P6 agent API · P7 agent core · P8 shell adapters & launchers · P9 teacher features · P10 two-laptop validation.

**Verification:** AT automated test · MT manual test · LT load test · RV review. "AT\*" needs a test DB or dependency that is pending approval (C6).

## 8.2 Functional requirements

| Req | Source | UC | Component | Existing evidence | Phase | Verify |
|---|---|---|---|---|---|---|
| FR-TA-01 | ORIG | UC-01 | BE-AUTH, FE-AUTH | `server.js:39-71`, `App.jsx:40-64` | P3/P4 | AT\* |
| FR-TA-02 | AUD S2 | UC-01 | BE-AUTH, BE-ADM | `server.js:57` (plaintext) | P4 | AT\* |
| FR-TA-03 | ORIG | UC-01 | BE-AUTH | `server.js:20-33` | P3 | AT\* |
| FR-TA-04 | ORIG | UC-02 | FE-AUTH | `App.jsx:66-71` | P9 | MT |
| FR-TA-05 | ORIG | UC-01 | FE-AUTH | `server.js:77` (unused) | P9 | MT |
| FR-TA-06 | ORIG/SEC | UC-01 | BE-AUTH | `server.js:49-61` | P4 | AT\* |
| FR-LM-01 | ORIG | UC-03 | BE-LAB, FE-DASH | `server.js:218`, `App.jsx:188` | P3 | AT\* |
| FR-LM-02 | ORIG | UC-04 | BE-LAB, FE-DASH | same | P3 | AT\* |
| FR-LM-03 | AUD B2-B4 | UC-03/04 | BE-LAB | — | P6 | AT\* |
| FR-LM-04 | ORIG | UC-18 | BE-LAB | `server.js:270-283`, `:342` | P3 | AT\* |
| FR-LM-05 | ORIG | UC-04 | FE-DASH | `App.jsx:136-166` | P9 | MT |
| FR-LM-06 | ORIG, AUD B5 | UC-06 | BE-LAB, BE-PART, BE-ATT | `server.js:243-263` | P6 | AT\* |
| FR-LM-07 | AUD B5 | UC-05 | BE-LAB | `server.js:246-251` | P6 | AT\* |
| FR-LM-08 | AUD B1 | UC-03/04 | BE-LAB, BE-MIG (M003) | — | P5/P6 | AT\* |
| FR-LM-09 | ORIG, AUD B1 | UC-03/04 | BE-LAB | `server.js:226` | P6 | AT\* |
| FR-LM-10 | ORIG | UC-12 | BE-LAB | `server.js:270` | P3 | AT\* |
| FR-SA-01 | ORIG, WF1-2 | UC-12 | LN | `start_lab.sh` | P8 | MT |
| FR-SA-02 | COR C5 | UC-12 | LN | — | P8 | MT |
| FR-SA-03 | WF3, RS | UC-12 | AG-AUTH | `start_lab.sh:18` (whoami) | P7 | AT/MT |
| FR-SA-04 | WF3, AUD TD-04 | UC-12 | BE-AUTH, BE-PART | — | P6 | AT\* |
| FR-SA-05 | ORIG, WF5 | UC-12 | BE-PART, AG-AUTH | `server.js:342-345` | P6/P7 | AT\* |
| FR-SA-06 | RS | UC-12 | AG-LIFE | — | P7 | MT |
| FR-SA-07 | ORIG | UC-12 | AG-SHELL, AG-LIFE | `start_lab.sh:53-81,116` | P8 | AT/MT |
| FR-SA-08 | RS | UC-12 | AG-FS | — | P7 | AT |
| FR-SA-09 | ORIG, WF12 | UC-17 | AG-LIFE, AG-Q | `start_lab.sh:68-78` | P7 | AT |
| FR-PC-01 | ADR D9 | UC-12 | BE-PART, BE-MIG (M004) | — | P5/P6 | AT\* |
| FR-PC-02 | ORIG, ADR D9 | UC-12 | BE-PART | `server.js:354-363` | P6 | AT\* |
| FR-PC-03 | WF13, AUD TD-12 | UC-16 | BE-PART | `server.js:348-351` (409) | P6 | AT\* |
| FR-PC-04 | ADR D9, AUD B8 | UC-12/16 | BE-PART, AG-SESS | — | P6/P7 | AT\* |
| FR-PC-05 | ADR D6/D10 | UC-16/18 | BE-PART, AG-SESS | `start_lab.sh:102-114` (global poll) | P6/P7 | AT |
| FR-PC-06 | COR C1 | UC-16/18 | BE-EXP | — | P6 | AT\* |
| FR-PC-07 | COR C1 | UC-16 | BE-EXP, BE-PART | — | P6 | AT\* |
| FR-PC-08 | COR C1 | UC-16/18 | BE-EXP | — | P6 | AT\* |
| FR-PC-09 | COR C1 | UC-18 | BE-EXP | — | P6 | AT\* |
| FR-PC-10 | ADR D10 | UC-06/18 | BE-EXP, BE-LAB | — | P6 | AT\* |
| FR-PC-11 | ADR D2, AUD TD-14 | UC-06/18 | AG-LIFE, AG-SHELL | `start_lab.sh:109` (defective) | P7/P8 | AT/MT |
| FR-PC-12 | COR C1, RS | UC-16 | AG-LIFE | — | P7 | AT |
| FR-PC-13 | ADR D9 | UC-17/18 | BE-PART, BE-EXP | — | P6 | AT\* |
| FR-CM-01 | ORIG, WF8 | UC-13 | AG-SHELL, AG-CMD | `start_lab.sh:88-99` | P8 | AT/MT |
| FR-CM-02 | AUD | UC-13 | AG-SHELL, AG-CMD | — | P8 | AT |
| FR-CM-03 | AUD TD-11 | UC-13 | AG-SHELL, AG-CMD | `sessions/6_commands.log` | P8 | AT |
| FR-CM-04 | RS | UC-13 | AG-SHELL | — | P8 | MT |
| FR-CM-05 | RS | UC-13 | AG-RED | — | P7 | AT |
| FR-CM-06 | RS | UC-13 | AG-LIFE, AG-CMD | — | P7 | AT |
| FR-CM-07 | Design | UC-13 | AG-SHELL | — | P8 | AT |
| FR-CM-08 | COR C2 | UC-13 | Docs | — | P10 | RV |
| FR-FM-01 | ORIG, AUD TD-10 | UC-14 | AG-FS | `track_files.sh` | P7 | AT/MT |
| FR-FM-02 | ORIG | UC-14 | AG-FS | `track_files.sh:73` | P7 | AT |
| FR-FM-03 | Design | UC-14 | AG-FS | — | P7 | AT |
| FR-FM-04 | Design | UC-14 | AG-FS | — | P7 | AT |
| FR-FM-05 | RS, WF13 | UC-16 | AG-FS | — | P7 | AT |
| FR-FM-06 | ORIG | UC-14 | AG-FS | `track_files.sh:51` | P7 | AT |
| FR-FM-07 | Design | UC-14 | AG-FS | — | P7 | AT |
| FR-FM-08 | RS | UC-14 | AG-FS, AG-EVT | — | P7 | AT |
| FR-FM-09 | ADR §5 | UC-14 | Docs | — | P10 | RV |
| FR-ED-01 | ADR D7 | UC-15 | AG-EVT | — | P7 | AT |
| FR-ED-02 | RS | UC-15 | AG-Q | — | P7 | AT |
| FR-ED-03 | RS | UC-15 | AG-Q, AG-COMM | — | P7 | AT |
| FR-ED-04 | RS | UC-15 | BE-ING, BE-MIG (M006) | — | P5/P6 | AT\* |
| FR-ED-05 | AUD S4 | UC-15 | BE-ING, BE-AUTH | `server.js:391-419` | P6 | AT\* |
| FR-ED-06 | RS | UC-15 | BE-ING | — | P6 | AT\* |
| FR-ED-07 | ADR §5 | UC-15 | BE-ING, AG-SESS | — | P6/P7 | AT\* |
| FR-ED-08 | AUD TD-31 | UC-15 | BE-ING, BE-MIG | `activity_logs`, `file_snapshots` (unused) | P5/P6 | AT\* |
| FR-ED-09 | SEC | UC-15 | BE-ING, AG-Q | — | P6/P7 | AT\* |
| FR-ED-10 | ADR D8 | UC-15/16 | BE-AUTH, AG-LIFE | — | P6/P7 | AT |
| FR-ED-11 | ADR D7 | UC-15 | AG-Q | — | P7 | AT |
| FR-TM-01 | ORIG | UC-07 | BE-MON, FE-DASH | `server.js:115-157`, `App.jsx:401-519` | P6/P9 | AT\*/MT |
| FR-TM-02 | COR C1 | UC-07 | BE-MON, FE-DASH | — | P9 | MT |
| FR-TM-03 | ORIG | UC-08 | BE-MON, FE-MODAL | `App.jsx:556-563` | P9 | MT |
| FR-TM-04 | ORIG, AUD TD-21 | UC-08 | BE-MON, FE-MODAL | `App.jsx:233-281` | P9 | AT/MT |
| FR-TM-05 | ORIG, AUD TD-34 | UC-07/08 | BE-MON, FE-DASH | `App.jsx:94` | P9 | AT\*/LT |
| FR-TM-06 | FR-CM-05, FR-FM-08 | UC-08 | FE-MODAL | — | P9 | MT |
| FR-TM-07 | AUD frontend | UC-03..06 | FE-DASH | `App.jsx:214,230` | P9 | MT |
| FR-TM-08 | AUD TD-19 | UC-04 | FE-DASH | `App.jsx:31-36` | P9 | AT |
| FR-TM-09 | ORIG | UC-08 | BE-MON, FE-MODAL | `sessions/*.log` | P9 | MT |
| FR-AT-01 | ADR D9, AUD B7 | UC-09/19 | BE-ATT | `server.js:308-323` | P9 | AT\* |
| FR-AT-02 | COR C3, RDM | UC-09/19 | BE-ATT, BE-CFG | — | P9 | AT\* |
| FR-AT-03 | RDM | UC-09/19 | BE-ATT | — | P9 | AT\* |
| FR-AT-04 | ORIG | UC-09 | BE-ATT, FE-ATT | `App.jsx:524-539` | P9 | MT |
| FR-AT-05 | RDM | UC-06/18/19 | BE-ATT, BE-EXP, BE-MIG (M007) | — | P5/P9 | AT\* |
| FR-AT-06 | OBJ-2 | UC-09 | BE-ATT, FE-ATT | — | P9 | MT |
| FR-AT-07 | COR C1 | UC-19 | BE-ATT, BE-CFG | — | P9 | AT\* |
| FR-HI-01 | RDM | UC-10 | BE-HIST, FE-HIST | — | P9 | AT\*/MT |
| FR-HI-02 | RDM | UC-10 | BE-HIST, FE-HIST | — | P9 | AT\*/MT |
| FR-HI-03 | RDM, ORIG | UC-11 | BE-HIST, FE-HIST | `App.jsx:450` (dead) | P9 | AT\*/MT |
| FR-HI-04 | RDM | UC-11 | BE-HIST, FE-HIST | — | P9 | AT\*/MT |
| FR-AD-01 | AUD TD-42 | UC-21 | BE-MIG | `db/schema.sql` | P5 | AT\* |
| FR-AD-02 | ADR D8 | UC-20 | BE-ADM | — | P6 | AT\* |
| FR-AD-03 | AUD TD-02 | UC-20 | BE-ADM | — | P4 | AT\* |
| FR-AD-04 | ORIG, AUD S7 | UC-21 | BE-SEC | `server.js:99-106` | P4 | AT\* |
| FR-AD-05 | AUD TD-01 | UC-21 | BE-CFG | `server.js:17` | P4 | AT |
| FR-AD-06 | ORIG | UC-20 | — (DB) | `schema.sql:69-85` | — | RV |
| FR-AD-07 | AUD DB | UC-21 | BE-ADM | — | P5 | AT\* |
| FR-LG-01 | COR C4 | UC-21 | BE-LEG, BE-CFG | `server.js:329-419` | P4 | AT\* |
| FR-LG-02 | COR C4, AUD S3 | — | BE-LEG, BE-SEC | `server.js:396,413` | P4 | AT\* |
| FR-LG-03 | COR C4 | — | BE-LEG | — | after P10 | RV |

## 8.3 Non-functional, security, privacy and platform requirements

| Req | Component(s) | Phase | Verify |
|---|---|---|---|
| NFR-PERF-01/02 | AG-Q, BE-ING, BE-MON, FE-MODAL | P10 | MT |
| NFR-PERF-03/04 | BE-ING, BE-PART | P10 | LT |
| NFR-PERF-05 | BE-MON | P9 | AT\*/LT |
| NFR-PERF-06/07 | AG-FS, AG-SHELL | P10 | MT |
| NFR-PERF-08 | BE-MON | P6 | RV |
| NFR-REL-01..03 | AG-Q, AG-FS, BE-ING | P7/P10 | AT/MT |
| NFR-REL-04, -07, -08 | BE-EXP, BE-PART | P6 | AT\* |
| NFR-REL-05/06 | BE (pool), AG-COMM | P4/P10 | MT |
| NFR-USE-01..05 | LN, AG-LIFE, FE-* | P8/P9/P10 | MT/RV |
| NFR-MAIN-01..07 | all | P3 onward | RV/AT |
| NFR-COMP-01..03 | BE routes, BE-MIG | P3/P5 | AT\*/RV |
| SEC-01 | BE-CFG | P4 | AT |
| SEC-02 | BE-AUTH, BE-ADM | P4 | AT\* |
| SEC-03..05 | BE-AUTH, BE-ING | P6 | AT\* |
| SEC-06, SEC-12 | BE-LEG | P4 | AT\* |
| SEC-07..11, SEC-13 | BE-SEC | P4 | AT\*/RV |
| SEC-14, SEC-15 | BE-CFG, repo hygiene | P3/P4 | RV |
| PRIV-01..05, -08 | AG-*, BE-ING | P7/P8 | AT/MT |
| PRIV-06, -10 | AG-LIFE, Docs | P7/P10 | MT/RV |
| PRIV-07 | BE-AUTH | P6 | AT\* |
| PRIV-09 | BE-ADM | after OD-09 | RV |
| CP-01..12 | AG-*, LN | P7/P8/P10 | AT/MT |
| DEMO-01..04 | Docs, LN | P8/P10 | MT |

## 8.4 Backward trace: Phase 0 defects → requirements

Every critical or high technical-debt item is covered:

| Audit item | Covered by |
|---|---|
| TD-01 hard-coded JWT secret | SEC-01, FR-AD-05 |
| TD-02 plaintext passwords | FR-TA-02, FR-AD-03, SEC-02 |
| TD-03 path traversal | SEC-06, FR-LG-02 |
| TD-04 no student auth | FR-SA-03/04 |
| TD-05 unauthenticated student endpoints | SEC-04/05, FR-LG-01, SEC-12 |
| TD-06 CORS/rate limit/leaks | SEC-07..10 |
| TD-07 bypassable monitoring | CON-07/08, PRIV-10 (documented, not fixed) |
| TD-10 tracker broken off macOS | FR-FM-01, CP-06 |
| TD-11 quoted commands | FR-CM-03 |
| TD-12 sessions not expired / 409 lockout | FR-PC-03, FR-PC-06..10 |
| TD-13 end-lab global close / invalid interval | FR-LM-06/07 |
| TD-14 shell not terminated | FR-PC-11, CP-07 |
| TD-15 duplicate log writers | FR-ED-08 (DB persistence) |
| TD-16 attendance heuristic | FR-AT-01..05 |
| TD-17 tracker 1-h lifetime | FR-PC-12, FR-FM-01 |
| TD-18 timezone types | NFR in DB design (Phase 2), M009 optional; OD-14 |
| TD-19 UTC date default | FR-TM-08 |
| TD-20 dead search | FR-HI-03 |
| TD-21 basename grouping | FR-TM-04 |
| TD-22 non-atomic duplicate check | NFR-REL-08 |
| TD-30/33 monoliths | NFR-MAIN-01/02 |
| TD-31 flat files | FR-ED-08 |
| TD-32 data model | FR-PC-01/02, FR-LM-08/09 |
| TD-34 full-log polling | FR-TM-05, NFR-PERF-05 |
| TD-36 dead endpoints | OD-07 |
| TD-40 no git | CON-11 (pending approval) |
| TD-41 no tests | NFR-MAIN-03 (tooling pending C6) |
| TD-42 no migrations | FR-AD-01 |
| TD-43 README inaccurate | PRIV-10, DEMO-01 (docs rewrite in P10) |

## 8.5 As-built verification status (`phase8-complete`, 2026-11-22)

This section records, for every requirement group, where the requirement is implemented and which evidence verifies it. "MT" refers to `docs/testing/manual-test-matrix.md` (not yet executed). Earlier phases: `docs/implementation/phase-4-security-log.md` … `phase-7-agent.md`.

| Requirements | Implementation | Automated evidence | Manual |
|---|---|---|---|
| FR-TA-01..06 | `AuthService`, `TokenService`, `AuthMiddleware`, `LoginScreen` | `test/security/*`, `test/http/*` | A1 |
| FR-LM-01..03, 08 | `LabSessionService.startOrSchedule`, `LabSessionRepository.insertOccurrenceChecked` (advisory lock) | `test/db/phase8-lifecycle-attendance.test.js` (start/overlap/limits, concurrent starts), `test/http/input-validation.test.js`, golden cases | A1–A3 |
| FR-LM-04, 10 | `getCurrent`, `ExpiryService` | `test/unit/expiry-service.test.js`, `test/db/connection-lifecycle.test.js` | A16 |
| FR-LM-05, FR-TM-08 | `App.jsx` (`useTicker`), `lib/time.js` | `frontend/test/lib.test.js` (local date, next slot, strict parsing, 3 time zones) | A2 |
| FR-LM-06, 07 | `LabSessionService.endOrCancel` | phase-8 DB test (end: `TEACHER_ENDED`, attendance frozen; cancel: times unchanged) | A15, A17 |
| FR-SA-01..02, NFR-USE-01 | `scripts/start_lab.sh`, `.ps1`, `.cmd` | `agent/test/launchers.test.js` (real scripts: Node check, pass-through, real agent) | A4, B1–B6 |
| FR-SA-03..09, FR-PC-*, FR-ED-*, FR-CM-*, FR-FM-* | agent + `ParticipationService`, `EventIngestionService` | `agent/test/*`, `test/db/agent-*.test.js`, `test/db/event-ingestion.test.js` (Phase 6/7) | A4–A13, A20 |
| FR-TM-01, 02 | `GET /api/active-sessions` (`connection_state`), `StudentGrid` (*Active* / *Connection lost* / *Disconnected*) | phase-8 DB timeline test; `frontend/test/lib.test.js` (`connectionLabel`, `disconnectedStudents`) | A5, A9 |
| FR-TM-03..06 | `GET /api/participations/:id/events` (cursor), `StudentModal` | phase-8 DB timeline test (incremental cursor, 400/404); `test/security/phase8-endpoints.test.js`; `lib.test.js` (`mergeEvents`, `splitTimeline`) | A6–A8 |
| FR-TM-04 "captured content" | **Deviation V7-1**: file contents are never sent; the view shows path, event, size, fingerprint, binary flag | event-ingestion tests refuse `content` | A7 |
| FR-TM-07 | `App.jsx` action error banner (`errorMessage`) | `lib.test.js` (`createApi`, `errorMessage`) | A3 |
| FR-TM-09 | `LegacyLogs` view, `parseFileLogs` by full path (TD-21) | `lib.test.js`; legacy-enabled golden master | — |
| FR-AT-01..03, 07 | `AttendanceService.computeRecords`, domain `Participation`, `ThresholdAttendancePolicy` | `test/services/attendance-compute.test.js` (thresholds, union, clipping, stale, roster), `test/domain/attendance-policy.test.js`, phase-8 DB policy test | A18 |
| FR-AT-04..06 | `GET /api/attendance`, `GET /api/labs/:id/attendance`, `saveFinal`, `AttendancePanel` | phase-8 DB end test (provisional → final, frozen), `expiry-service.test.js` (finalize on natural end) | A15, A16, A18 |
| FR-HI-01..04 | `GET /api/labs` (with frozen counts), `/api/labs/:id`, `/api/students?q`, `/api/students/:usn/history`, `HistoryView` (*Activity* opens the timeline) | phase-8 DB history test; `phase8-endpoints.test.js` | A19 |
| FR-AD-01 (rollout) | `MigrationRunner` `skipManual`, runbook L1–L9 | `test/db/rollout-order.test.js`, `test/db/backup-rehearsal.test.js`, `test/db/cleanup-tool.test.js` | D1 |
| NFR-PERF-03, 04, 05 | ingestion, heartbeat, timeline cursor | `npm run test:load`: p95 events 167.7 ms (≤ 500), status 31.0 ms (≤ 100), idle poll 116 B (≤ 50 KB) at 359 000 stored events (`docs/testing/load-test-results.json`) | — |
| NFR-PERF-01, 02, 06, 07 | — | — | A6, A7, C1, C2 |
| NFR-PERF-08 | async reads/appends | `test/static/no-sync-io.test.js` | — |
| NFR-REL-02, 04, 07, 08 | idempotent insert, grace, expiry, per-student advisory lock + monotonic `GREATEST` | ingestion tests; phase-8 DB policy test (reconnect within grace); expiry tests; 20 concurrent logins | — |
| NFR-REL-01, 03, 05, 06 | agent queue, backend restart | agent queue tests (torn line, replay) | A10, A12–A14 |
| NFR-MAIN-04 | `.env.example`, agent README table | `test/static/config-documented.test.js` | — |
| NFR-USE-02..05 | launchers, agent messages, notice, unchanged look | launcher tests (Node missing/too old) | B6, A4, C3 |
| CP-10 | `wslDriveMountWarning` | `agent/test/launchers.test.js` | B2 |
