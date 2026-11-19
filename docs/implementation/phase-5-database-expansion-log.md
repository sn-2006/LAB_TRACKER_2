# Phase 5: Database Expansion (implementation log)

Date: 2026-11-19. Scope: Change groups [C]–[H] from `docs/design/06-data-design.md`.
**The live database `lab_tracker` was not touched.** All work and tests executed strictly against `lab_tracker_test` and `lab_tracker_rehearsal_test`.

## 1. Migrations Implemented

| Migration | Group | Summary | Reversible |
|---|---|---|---|
| `0004_occurrence_lifecycle` | [C] | Added `created_by` (FK teachers), `cancelled_at`, `ended_at`, `attendance_finalized_at` to `active_lab_sessions`. Enforced interval validity constraint `CHECK (end_time > start_time)` (NOT VALID -> VALIDATE pattern with precondition check). | Yes |
| `0005_participations` | [D] | Created `lab_participations` table implementing the Participation domain entity. Columns: `participation_id` (PK), `lab_session_id` (FK `active_lab_sessions`), `usn` (FK `students`), `first_joined_at`, `last_seen_at`, `closed_at`. Constraints: `UNIQUE (lab_session_id, usn)`, time ordering checks (`last_seen_at >= first_joined_at`, `closed_at >= first_joined_at`). | Yes |
| `0006_connections` | [E] | Added active connection tracking columns to `student_lab_sessions`: `participation_id` (FK `lab_participations`), `last_seen_at`, `close_reason`, `client_platform`, `client_host`, `agent_version`. Added constraint `CHECK (close_reason IN ('STUDENT_EXIT', 'SUPERSEDED', 'HEARTBEAT_TIMEOUT', 'LAB_ENDED', 'TEACHER_ENDED'))`. Created partial unique index `student_lab_sessions_one_open_per_student` on `(usn) WHERE logout_time IS NULL` preventing multiple concurrent open connections for a student. | Yes |
| `0007_activity_events` | [F] | Added structured event storage columns to `activity_logs` and `file_snapshots`. Added `event_id UUID UNIQUE` on both tables for event deduplication and idempotent batch delivery (FR-ED-04, NFR-REL-02). Added `participation_id` FKs, `seq`, `occurred_at`, `received_at`. Added shell and execution columns (`cwd`, `exit_code`, `shell`, `history_id`, `redacted`, `detail`) to `activity_logs`. Added file tracking columns (`relative_path`, `size_bytes`, `truncated`, `is_binary`) to `file_snapshots`. Added event type CHECK constraints. | Yes |
| `0008_attendance_records` | [G] | Created `attendance_records` table storing frozen attendance records at lab occurrence conclusion (FR-AT-05). Composite PK `(lab_session_id, usn)`. Columns: `status`, `connected_seconds`, `first_joined_at`, `last_seen_at`, `connection_count`, `policy_id`, `computed_at`. Constraints: `CHECK (lower(status) IN ('present', 'late', 'partial', 'absent'))`, non-negative integer checks for `connected_seconds` and `connection_count`. | Yes |
| `0009_indexes` | [H] | Created 13 performance and foreign-key indexes covering time ranges (`idx_als_time_window`), FK relationships (`idx_als_created_by`, `idx_als_lab_id`, `idx_lp_lab_session_id`, `idx_lp_usn`, `idx_sls_usn`, `idx_sls_participation_id`, `idx_sls_lab_id`, `idx_al_student_lab_id`, `idx_fs_student_lab_id`, `idx_ar_usn`), and chronological event timelines (`idx_al_participation_occurred`, `idx_fs_participation_occurred`). | Yes |

## 2. Test Execution & Verification

| Test Suite | Result | Details |
|---|---|---|
| `npm run test:db` (PostgreSQL) | **41 / 41 passed** | 100 % pass rate across all database integration test suites: backup and rehearsal tools (6 tests), migration runner and migrations 0000–0009 (23 tests), password admin tools (9 tests), repository SQL (3 tests). |
| Migration rollback & re-apply | **Passed** | Verified full round-trip up to 0009, 6-step rollback (0009 down to 0004), status tracking, and re-application up to 0009. |
| Constraint verification | **Passed** | Verified interval constraints, duplicate session lockout, composite PKs, foreign keys, and UUID event deduplication. |
| In-memory test suite (`npm test`) | **299 / 299 passed** | 100 % pass rate across all 6 test suites including both promoted golden masters (`legacy-api` and `legacy-api-enabled`), security, domain, HTTP and input validation. |
| Static analysis & syntax checks | **Passed** | 107 JS files checked with `node --check`; zero syntax errors; all modules <= 400 lines; domain purity and SQL safety preserved. |

## 3. Database Safety Confirmation

- The live database `lab_tracker` was **never connected to or modified**.
- Migration tests executed strictly on `lab_tracker_test` and `lab_tracker_rehearsal_test`.
- Rehearsal tools and backup tools refuse non-test targets unless explicitly verified.
