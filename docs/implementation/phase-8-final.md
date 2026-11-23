# Phase 8: Final integration (implementation log)

Date: 2026-11-22. Scope: approved work packages 8.1–8.8:

- migration rollout fix;
- lab lifecycle;
- teacher monitoring dashboard;
- attendance;
- student launchers;
- load and security testing;
- documentation and diagrams;
- history/search, the legacy cleanup tool and the schedule-date fix.

**Safety statements**

- **Live database:** `lab_tracker` was not touched. Only `lab_tracker_test` and `lab_tracker_rehearsal_test` were used, by the tests, the rehearsal and the load test.
- **Unchanged files:**
  - migrations 0000–0009;
  - the `.env` files;
  - the dependencies and lockfiles;
  - the approved golden files (the check is S7).
- **Git:** there is no remote and nothing was pushed; the earlier tags are unchanged.

## 1. Commits (after `phase7-complete`)

| Commit | Work package | Content |
|---|---|---|
| `2bdb1a6` | 8.1 | Migration runner `skipManual` / `--skip-manual`: 0004–0009 can be applied while the manual plaintext migration 0003 is still pending; `down` reverts in applied order; rehearsal compares only pre-existing tables |
| `7e3a399` | 8.2, 8.3, 8.4, 8.8 | Lab lifecycle rules (overlap lock, limits, `created_by`, end vs cancel per occurrence, `TEACHER_ENDED`), policy attendance (provisional/final, frozen records), cursor timeline, `active-sessions` with connection state, history/search APIs, per-student join lock and monotonic times |
| `b152368` | 8.1, 8.8 | `npm run cleanup-legacy-data` (dry run by default) and runbook L1–L9 |
| `af3ac4a` | 8.3, 8.4, 8.8 | Dashboard split into components; timeline, connection states, attendance statuses, error display, local-date scheduling, search, History tab |
| `86a6af1` | 8.5 | Launchers `start_lab.sh` / `.ps1` / `.cmd`; old script in `scripts/legacy/`; robust `.env` reader (TD-47) |
| `95c48f6` | 8.6 | Load test, `computeRecords` tests, configuration-documentation and no-sync-I/O static checks; asynchronous legacy appends |
| `22cdfed` | 8.6 | Security tests for the new teacher endpoints |
| `76b7763` | 8.8 | Attendance counts per lab; history → recorded activity (FR-HI-01/02/04) |
| `88fadec` | 8.5 | WSL drive-mount warning (CP-10) |
| `c1c99d3` | 8.3 | *Disconnected* students on the dashboard (FR-TM-02) |
| `c8e5ce4` | 8.6 | Load test renamed `load-generator.js` (it matched `node --test`'s `*-test.js` pattern) |
| (docs commit) | 8.7 | README, setup guide, manual test matrix, limitations, API spec, traceability, technical debt, as-built diagrams, pattern map, this log |
| (fix commit) | 8.4 | `GET /api/attendance`: the legacy fallback for pre-Phase 8 occurrences used its own "highest `lab_session_id`" selection instead of the occurrence already selected (latest started, not cancelled); it now receives that `lab_session_id`. DB regression test, verified to fail with the old query |
| (golden commit) | — | Promotion of the approved golden candidate (default set), approved 2026-11-23 |

## 2. Work packages

| WP | Result |
|---|---|
| 8.1 Rollout fix | `up --skip-manual` applies everything except 0003; `up --to 0003 --skip-manual` applies 0003 last. Runbook rewritten as L1–L9 (backup → rehearsal → `up --skip-manual` → cleanup → hash → student passwords → deploy + smoke test → clear plaintext + 0003 → post-checks), with a rollback table |
| 8.2 Lab lifecycle | Overlap check under advisory lock 74001235 (409 `OVERLAP`); 1..`MAX_LAB_MINUTES` (400 `INVALID_DURATION`); start ≥ now − 60 s (400 `START_IN_PAST`); `created_by`; end = `ended_at` + close that lab's connections (`TEACHER_ENDED`) + finalise attendance; cancel = `cancelled_at`, times unchanged |
| 8.3 Teacher dashboard | Cards *Active* / *Connection lost* / *Disconnected*; incremental timeline (3 s, cursor) with commands, files by path, redacted/truncated/gap markers; errors shown; confirm before end/cancel; legacy sessions keep the flat-file view |
| 8.4 Attendance | `ThresholdAttendancePolicy` (75 %, 10 min, stale not counted, roster = active students; D8-4); union of connection intervals; provisional while running; frozen on teacher end and by the expiry run |
| 8.5 Launchers | Node ≥ 20 check, clear errors (exit 2), options passed through, `--shell` set by the launcher; tested with the real scripts |
| 8.6 Load/security | NFR-PERF-03/04/05 pass at 60 agents (§4); 3 new security tests; 2 static checks; `computeRecords` unit tests |
| 8.7 Documentation | `README.md`, `docs/operations/two-laptop-setup.md`, `docs/operations/limitations.md`, `docs/testing/manual-test-matrix.md`, API spec §7.1, traceability §8.5, technical debt (Phase 8 status), `diagrams/cls-backend-phase8-as-built.puml`, `diagrams/cls-agent-as-built.puml`, `docs/design/10-pattern-map.md` |
| 8.8 History, cleanup, schedule date | `GET /api/labs` (+ counts), `/api/labs/:id`, `/api/students?q`, `/api/students/:usn/history`; History tab; cleanup tool; local-date schedule form (TD-19) |

## 3. Defects found and fixed during Phase 8

| Defect | Fix | Regression test |
|---|---|---|
| Rollout order: pending manual 0003 blocked 0004–0009 | `skipManual` | `test/db/rollout-order.test.js` |
| 20 concurrent logins of one student → 500 (CHECK `lab_participations_time_order`): timestamps were taken before the row lock | Per-student advisory lock (namespace 74001236) + `GREATEST` on `last_seen_at` / `logout_time` | phase-8 DB test (20 concurrent logins) |
| Timeline cursor at millisecond precision could skip events received in the same millisecond | `received_at = clock_timestamp()`, microsecond cursor | phase-8 DB timeline test |
| "Start now" could be reported as *scheduled* when the database clock was ahead of the app clock | Immediate start is always `active` | phase-8 DB test |
| Phase 6 test with a fixed date (`2026-11-22T12:00Z`) would fail after that date | Relative times | `agent-routes.test.js` |
| Timeline test read unrelated `%TEMP%` log files | Own `mkdtemp` sessions directory | phase-8 DB test |
| Schedule form accepted impossible dates (`2026-13-45 99:99` parsed by V8) | Strict field check | `frontend/test/lib.test.js` |
| Legacy log endpoints appended synchronously on the request path (NFR-PERF-08) | `appendLineAsync` | `no-sync-io.test.js`, `path-traversal.test.js` |
| Missing: attendance counts in the lab list (FR-HI-01), history → activity (FR-HI-02/04), *disconnected* state (FR-TM-02), WSL warning (CP-10) | Implemented | phase-8 DB history test, `lib.test.js`, `launchers.test.js` |
| The load test file name matched `node --test` defaults | Renamed | — |
| `GET /api/attendance` legacy fallback selected a different occurrence (highest id, possibly scheduled or cancelled) than the Phase 8 path (latest started) | `findPresentAtEndOfSession(lab_session_id)` with the selected id; no started occurrence → `[]` | phase-8 DB test "legacy fallback uses the SAME selected lab_session_id" (fails with the old query) |
| `docs/audit/technical-debt.md` contained a second copy of itself inside the TD-11 row (Phase 7 edit) | Repaired | — |

## 4. Test results (release run, 2026-11-23, after golden promotion)

| Suite | Result |
|---|---|
| Backend `npm test` | **375 / 375 pass** (golden cases are reported individually once they match; both golden sets pass) |
| Backend `npm run test:db` (`lab_tracker_test`) | **86 / 86 pass** |
| Agent `npm test` | 51 tests: **50 pass**, 1 skipped (POSIX file modes, not enforced on Windows). Includes real Bash 5.3 and Windows PowerShell 5.1 hooks and launchers |
| Frontend `npm test` | **9 / 9 pass** (also in `TZ=America/New_York` and `TZ=Asia/Kolkata`); `vite build` succeeds; server-side render smoke test of all components (13 trees) |
| Static checks | S1–S3, S5–S7b, SEC1–SEC6, GIT1–GIT4 pass. S4 fails only for `test/db/migrations.test.js` (450 lines, TD-53). S8/S8b ("frontend/scripts unchanged") are Phase 4 freeze rules that Phase 8 intentionally lifts |
| Coverage (backend unit + DB) | 96.4 % lines, 89.2 % branches overall; every service ≥ 75 % lines (lowest: `legacy-student.service.js` 75.3 %, `token.service.js` 82.7 %) |
| Coverage (agent) | 97.4 % lines, 85.9 % branches; lowest `terminal-io.js` 68 % (real console prompts, manual test B4) |

**Load test** (`npm run test:load -- --agents 60 --seconds 120`):

- Setup: the production `server.js` in its own process, on the same laptop as the load generator.
- Results: `docs/testing/load-test-results.json`.

| Requirement | Measured | Target | Result |
|---|---|---|---|
| NFR-PERF-03 `POST /api/agent/events` (100 events) | p95 **167.7 ms** (p99 209.7, 3 590 batches, 0 errors) | ≤ 500 ms | PASS |
| NFR-PERF-04 `GET /api/agent/status` | p95 **31.0 ms** (p99 86.0, 720 calls, 0 errors) | ≤ 100 ms | PASS |
| NFR-PERF-05 idle incremental poll | max **116 bytes** with 359 000 stored events | ≤ 50 KB | PASS |
| `GET /api/active-sessions` with 60 students | 11.8 KB, 16 ms | — | — |

## 5. Decisions applied (Phase 8 plan defaults)

| ID | Default applied |
|---|---|
| D8-4 | 75 % present, late after 10 min, stale time not counted, roster = all active registered students |
| D8-5 | `MAX_LAB_MINUTES` 480, past tolerance 60 s |
| D8-6 | `scripts/start_lab.sh` replaced; old script in `scripts/legacy/start_lab_legacy.sh` |
| D8-9 | Legacy endpoints stay (disabled by default) until the two-laptop run; retirement is a separate decision |
| D8-10 | Dead endpoints, `TIMESTAMPTZ` conversion and HTTPS out of scope (limitations document) |
| D8-11 | Diagrams are PlantUML sources; rendering is a manual step |
| D8-12 | The project report itself is not written in this phase |

## 6. Deviations from the design

| ID | Deviation | Reason |
|---|---|---|
| V8-1 | No `HistoryService` class: history is served by `LabSessionService`, `AttendanceService` and `StudentRepository` | Each query belongs to an existing responsibility; a pass-through class would add no behaviour |
| V8-2 | Attendance window at least 1 s; connected time in whole seconds | Avoids division by zero for zero-length windows; negligible for real labs |
| V8-3 | `PresentAtEndPolicy` is not used on a request path; old occurrences use the legacy repository query | Their participation data does not exist (TD-58) |
| V8-4 | Agent events are validated by `validation/event-schema.js`, not by the domain `MonitoringEvent.validate()` template method | Phase 7 choice (one table per type, clear rejection reasons); domain classes stay unit-tested (TD-58) |
| V8-5 | The *Disconnected* state (FR-TM-02) is derived on the dashboard from the provisional attendance of the running lab | No golden-master change to `active-sessions` beyond the reviewed one |
| V8-6 | `AgentSession` (agent design) is a private record in `MonitoringAgent`, not a class | It has no behaviour of its own |
| V8-7 | End and cancel ask for confirmation (one extra click) | Prevents ending a lab by mistake; still ≤ 3 interactions (NFR-USE-03) |

## 7. Golden master (approved 2026-11-23, promoted)

The pending default-set changes are listed in full in `docs/implementation/golden-review/phase8-pending-default.md`. The file was regenerated at the end of the phase and verified to be identical to the current candidate.

**Changed (10 cases):**
- `active-sessions` ×2: new fields `participation_id`, `lab_session_id`, `connection_state`, an agent row, asynchronous reads.
- `start-lab` now / scheduled / db error: `created_by`, a transaction with the overlap check.
- `end-lab` with session / nothing to end / db error: an occurrence-specific end, `TEACHER_ENDED`, attendance finalisation, the new messages.
- `attendance` rows / db error: policy-based records.

**Added (5 cases):**
- overlap → 409;
- duration over 480 → 400;
- start in the past → 400;
- cancel a scheduled lab → 200;
- unknown `lab_session_id` → 404.

**Unchanged:** 42 default cases; all 63 legacy-enabled cases.

Before promotion, the attendance selection fix (§3) was applied as requested. The regenerated diff differs from the reviewed one only in the `attendance rows` case: the legacy query now reads `l.lab_session_id = $1` with params `[5]` (the selected occurrence) instead of a sub-select of the highest id. The review document was updated to this final diff, the default set promoted (`promote-golden.js --approved --set default`), `npm test` is green, and the annotated tag `phase8-complete` was created. The static check S7 ("golden unchanged since `dc59318`") is superseded by this promotion.

## 8. Live rollout (prepared, not executed)

`docs/operations/migration-runbook.md` steps L1–L9 are ready and were rehearsed on `lab_tracker_rehearsal_test` (`npm run db-rehearsal`). Executing them on `lab_tracker` needs your **separate approval**:

- L1 backup;
- L4 `up --skip-manual`;
- L4b cleanup;
- L5 hash teacher passwords;
- L6 set student passwords;
- L8 clear plaintext + `up --to 0003 --skip-manual`.

## 9. Manual steps for the owner

1. **Two-laptop matrix A1–A20** (`docs/testing/manual-test-matrix.md`).
2. **Platform runs:**
   - B1 Linux;
   - B2 WSL;
   - B3 macOS (optional);
   - B4 interactive PowerShell;
   - B5 Git Bash;
   - B6 error messages.
3. **Overhead and look:**
   - C1 agent CPU/memory;
   - C2 prompt latency;
   - C3 screenshots.
4. **Release preconditions:**
   - D1 live rollout (after approval);
   - D2 render the PlantUML diagrams;
   - D3 legacy retirement decision.

## 10. Local rollout record (2026-11-23, local `lab_tracker`, approved by the owner)

| Step | Result |
|---|---|
| L1 backup | `C:\Users\sharo\LabTrackerBackups\lab_tracker-2026-11-23T04-35-08-212Z` (outside the repository); restore check passed, 8 tables, row counts identical |
| L2 rehearsal | `REHEARSAL PASSED` (fingerprint matches baseline; all migrations incl. 0003 on the scratch copy; row counts unchanged; scratch DB dropped) |
| L3 / L4 | Baseline recorded; 0001, 0002, 0004–0009 applied; **0003 pending (manual)** |
| L4b | 1 stale open legacy session closed; nothing else changed |
| L5 | 1 teacher hashed; plaintext **kept** (state "hash + plaintext") |
| L6 | **Pending** (student passwords are typed by the owner at a hidden prompt) |
| L7 | Health 200, current-lab 200, legacy start-session 404; teacher login 200 with the existing password, wrong password 401; `/api/me`, `/api/active-sessions`, `/api/next-lab`, `/api/attendance`, `/api/labs` 200 |
| Row counts after | Pre-existing tables identical to the L1 `row-counts.json` (17 / 0 / 0 / 1 / 6 / 3 / 1 / 0); new `lab_participations`, `attendance_records` empty |
| L8 / L9 | **Not executed** — needs separate approval (clear plaintext + 0003) |
