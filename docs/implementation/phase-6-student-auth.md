# Phase 6: Student Authentication and Connection Management (implementation log)

Started 2026-11-21 with another tool; audited and completed 2026-11-22. Scope: student login with bcrypt, student JWTs, joining the active lab occurrence, participation tracking, connection-bound tokens and supersede, heartbeat and last-seen, reconnection within `RECONNECT_GRACE_SECONDS` (300 s), stale connection expiry, student logout, teacher APIs for connected students and connection history.
Not in this phase: agent event ingestion, the Student Monitoring Agent (Phase 7), the end-lab semantics fix (TD-51), attendance finalisation.
**The live database `lab_tracker` was not touched.** All database work used `lab_tracker_test` and `lab_tracker_rehearsal_test`. No migration was added or changed (0000–0009 unchanged since `phase5-complete`).

## 1. Transfer audit (state found on 2026-11-22)

| Item | Found | Note |
|---|---|---|
| Git | all Phase 6 work **uncommitted** (11 modified, 8 untracked files) on top of `phase5-complete` (`b61e1b4`) | |
| Tag `phase6-complete` | **did not exist**, although the previous version of this document said "Sealed with Git tag `phase6-complete`" | claim corrected |
| `npm test` / `npm run test:db` | 317 / 317 and 49 / 49 passing | the counts in the previous version were accurate |
| Golden files, frontend, migrations | unchanged | |

Feature assessment of the transferred code:

| Feature | State found | Gap |
|---|---|---|
| Student login (bcrypt, timing-safe) | implemented | — |
| Student JWT, connection-bound check | implemented | `401 REVOKED` did not say why |
| Join active occurrence, `NO_ACTIVE_LAB` + `next_lab` | implemented | concurrent logins of one student → unique-index error → HTTP 500 |
| Participation tracking / resume | implemented | — |
| Supersede earlier connection | implemented | — |
| Heartbeat, `active` / `ending` / `ended` | implemented | revived connections silent far beyond the grace period (only expiry was meant to stop them, and expiry never ran) |
| Stale connection expiry | **partial**: `expireStale()` / `closeStaleBefore()` existed but **nothing called them**; ended labs were never processed (`closeAllForSession` unused) | no `ExpiryService`, no timer (seq-06) |
| Student logout | **defective**: the client's `reason` was stored as given; `student_exit` (the documented value) violates the `close_reason` CHECK of migration 0006 → HTTP 500 on a real database (hidden by the fake pool); clients could also claim `LAB_ENDED` etc. | |
| Client info | stored unvalidated (any type/length) | SEC-10 |
| Rate limiting | agent and teacher logins shared one limiter: failed agent logins with a teacher's login ID locked that teacher out of the dashboard | |
| Teacher: connected students | `listActiveParticipants` existed but **no route** served it | |
| Teacher: connection history | `/api/students/:usn/connections` and `/api/participations/:id/connections` implemented; `/api/students/:usn/history` duplicated `/connections` with a shape that contradicts API spec §7.1 (FR-HI-04) | parameter validation weak (`parseInt('5abc')` accepted) |
| `closeAllForSession` | would violate `lab_participations_closed_after_joined` when the end time lies before a join (database vs application clock) | found by a new PostgreSQL test |

## 2. Commits

| Commit | Content |
|---|---|
| `7d2eaca` | The transferred Phase 6 code and tests, committed **unchanged** (317/317, 49/49) so the history separates the transferred work from the completion |
| `52e2dba` | Completion: `ExpiryService` + timer, grace check in the heartbeat, logout reason fix, client-info validation, login race retry, separate agent rate limiter, `REVOKED` close reason, `GET /api/active-participants`, parameter validation, removal of the non-spec `/history` route, `closeAllForSession` clamp, new settings, tests |
| `ad4bb15` | HTTP end-to-end lifecycle test against the test database |
| (this commit) | Documentation |

## 3. Components (as built)

1. **`TokenService.issueStudentToken`**: HS256; `role: "student"`, `sub` = USN, `usn`, `login_id`, `name`, `connection_id`, `participation_id`, `lab_session_id`; `exp` = lab end + `RECONNECT_GRACE_SECONDS`; issuer/audience as teacher tokens.
2. **`StudentRepository`**: `findByLoginIdForAuth`, `findByLoginId`, `findByUsn`, `search`, `findRoster`.
3. **`AuthService.authenticateStudent`**: bcrypt via `Student.verifyPassword`; unknown, inactive, unhashed or over-long input costs the same work (`burn()`) and gives the same 401.
4. **`ParticipationRepository`**: participations and connections (`lab_participations`, `student_lab_sessions`), `withTransaction`; `touchConnection(…, { notBefore })` with the grace check in one statement; `closeStaleBefore` (agent connections only); `findEndedSessionsWithOpenWork`; `closeAllForSession` (clamped to join times); teacher listings.
5. **`ParticipationService`**: `joinLab` (supersede → find-or-create participation → new connection, retried on a unique-index race), `heartbeat`, `leave` (always `STUDENT_EXIT`), `expireStale`.
6. **`ExpiryService`** (new, seq-06): `runOnce()` closes connections silent beyond the grace period (`HEARTBEAT_TIMEOUT`, logout = last seen) and, for every ended, non-cancelled occurrence with open work, its connections and participations (`LAB_ENDED`, at the end time). Started by `server.js` every `EXPIRY_INTERVAL_SECONDS` (default 30, `0` = off), runs immediately at start-up, never overlaps, logs failures, stopped before the pool closes on shutdown.
7. **`createRequireStudentAuth`**: valid student token + bound connection still open, else `401 REVOKED` with `close_reason`.
8. **Agent routes**: `POST /api/agent/login`, `GET /api/agent/status`, `POST /api/agent/logout`.
9. **Teacher routes**: `GET /api/active-participants`, `GET /api/students/:usn/connections`, `GET /api/participations/:id/connections`. `GET /api/active-sessions` unchanged (golden master).

Settings (validated, documented in `backend/.env.example`): `HEARTBEAT_STALE_SECONDS` 30 (must be smaller than the grace period), `RECONNECT_GRACE_SECONDS` 300, `LAB_ENDING_WARNING_SECONDS` 120, `EXPIRY_INTERVAL_SECONDS` 30.

## 4. Behaviour verified

| Behaviour | Requirement | Verified by |
|---|---|---|
| Stale within grace → heartbeat resumes the same connection | FR-PC-06/07 | unit, PostgreSQL, HTTP end-to-end (200 s silence) |
| Silent beyond grace → closed at last-seen time, `heartbeat_timeout`; participation stays open; re-login resumes it | FR-PC-08/09/03 | unit, PostgreSQL, HTTP end-to-end |
| Re-login supersedes; the old token is `REVOKED` (`superseded`), the new one works | FR-PC-04, SEC-04 | PostgreSQL (middleware), HTTP end-to-end |
| Concurrent logins of one student → no error, one open connection, one participation | FR-PC-04, NFR-REL-08 | PostgreSQL (3 parallel joins) |
| Heartbeat states `active` / `ending` / `ended` | FR-PC-05/10 | unit |
| Logout → `STUDENT_EXIT` stored (CHECK accepted), token revoked; foreign reasons refused | FR-SA-09, FR-PC-13 | HTTP, PostgreSQL, end-to-end |
| Expiry run: stale agent connections closed; legacy sessions and fresh connections untouched; idempotent | FR-PC-08 | unit, PostgreSQL |
| Ended lab → connections and participations closed `LAB_ENDED` at the end time; earlier reasons kept; cancelled/running labs ignored; clock-skew clamp | FR-PC-10 | PostgreSQL, end-to-end |
| Token `exp` = lab end + grace | SEC-04 | PostgreSQL |
| Teacher view ACTIVE/STALE, teacher-only; history in order with reasons | FR-TM-01/02, FR-PC-13 | HTTP, PostgreSQL, end-to-end |
| No cross-role lockout between agent and teacher logins | SEC-08 | HTTP |
| No password or token in logs | SEC-13/14 | HTTP |

## 5. Test results (final)

| Suite | Result |
|---|---|
| `npm test` | **335 / 335 pass** (golden sets `default` and `legacy-enabled` unchanged and passing) |
| `npm run test:db` | **61 / 61 pass** (`lab_tracker_test`, `lab_tracker_rehearsal_test`) |
| Static/security checks | all pass except S4 for the Phase 5 file `test/db/migrations.test.js` (450 lines, TD-53); dependencies, lockfile, frontend, `scripts/`, golden files and migrations unchanged; no secrets in tracked files; every `jwt.verify` pins the algorithm |

## 6. Deviations and decisions

| # | Decision | Reason |
|---|---|---|
| V6-1 | Agent connected-students view is a new route `GET /api/active-participants` | `GET /api/active-sessions` is frozen by the approved golden master (TD-52) |
| V6-2 | `GET /api/students/:usn/history` removed | duplicated `/connections` with a shape contradicting API spec §7.1; belongs to the history phase |
| V6-3 | Grace check also in the heartbeat (not only in the expiry run) | server-authoritative FR-PC-08 between expiry ticks |
| V6-4 | Logout reason restricted to `student_exit` | the 0006 CHECK accepts upper-case values only; clients must not claim server reasons |
| V6-5 | `ExpiryService` closes ended labs via `findEndedSessionsWithOpenWork` (not `findEndedNotFinalized`) and does not finalise attendance | bounded query; attendance finalisation is the attendance phase |
| V6-6 | Ended labs are closed with `LAB_ENDED`, also after a teacher end | the legacy end-lab path does not record that the teacher ended it (TD-51) |
| V6-7 | One existing unit test changed: the heartbeat-states test now sends heartbeats every 60 s instead of once after 30 min | 30 min of silence must close the connection (FR-PC-08); the asserted states are unchanged |
| V6-8 | Unit-test fakes moved to `test-support/participation-fakes.js` | 400-line rule |

## 7. Remaining gaps (outside the defined scope or blocked by the golden freeze)

- TD-51: teacher end-lab does not record `TEACHER_ENDED` / `ended_at` (needs a reviewed golden change).
- TD-52: `active-sessions` and `active-participants` to be merged.
- Agent event ingestion (`POST /api/agent/events`) and the agent itself: later phases.
- TD-53, TD-54: see `docs/audit/technical-debt.md`.

## 8. Tag

`phase6-complete` is created on the documentation commit only after the final `npm test`, `npm run test:db` and the checks above pass (see the closing report). Existing tags were not moved.
