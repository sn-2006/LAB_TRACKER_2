# Data Design: ER Model and Object–Relational Mapping

Diagrams: `diagrams/er-as-is.puml` (transcribed from `db/schema.sql`) and `diagrams/er-to-be.puml` (proposed).
**Migration IDs are intentionally not fixed here.** Changes are grouped into change groups [A]–[J]. The `M000…M010` numbers in `docs/audit/existing-vs-proposed-architecture.md` §5 are provisional and will be assigned in the migration phase after the live schema has been compared with `schema.sql` (ASM-08).

## 6.1 As-is summary (Phase 0 evidence)

Eight tables (verified against the live DB, 2026-11-18; live `teachers` lacks 2 UNIQUE and 4 NOT NULL constraints declared in `schema.sql`). Only PK/UNIQUE constraints; no FK indexes; `TIMESTAMP` without time zone; plaintext `teachers.password`. `activity_logs` and `file_snapshots` exist but are unused; monitoring data lives in flat files under `sessions/`. `student_lab_sessions.lab_id` references the lab *definition*, not the occurrence (`docs/audit/database-audit.md`).

## 6.2 Class → table mapping

| Class | Table | Mapping notes |
|---|---|---|
| `Teacher` | `teachers` (existing) | `teacher_id`, `login_id`, `name`, `email`, `teacher_code`; `passwordHash` → new `password_hash` [B] |
| `Student` | `students` (existing) | `usn` = PK; `clg_email` → `collegeEmail`; new `password_hash`, `is_active` [B] |
| `Lab` | `lab_sessions` (existing name kept) | Lab definition; `is_active` untouched (OD-07) |
| `LabSession` | `active_lab_sessions` (existing) | Occurrence; new `created_by`, `cancelled_at`, `ended_at`, `attendance_finalized_at` [C]. State derived (no status column) |
| `Participation` | `lab_participations` (new) [D] | `UNIQUE (lab_session_id, usn)` implements the qualifier `[usn] → 0..1` |
| `Connection` | `student_lab_sessions` (existing) | `student_lab_id` = connectionId; new `participation_id`, `last_seen_at`, `close_reason`, client columns [E]; one open connection per student via partial unique index |
| `CommandEvent`, `AgentEvent` | `activity_logs` (existing, extended) [F] | Discriminator `event_type`; `command` reused; `output` stays unused (output capture excluded, X-4) |
| `FileEvent` | `file_snapshots` (existing, extended) [F] | `content`, `hash` reused; `file_name` keeps the basename for legacy readers; new `relative_path` is authoritative |
| `AttendanceRecord` | `attendance_records` (new) [G] | PK `(lab_session_id, usn)`; `policy_id` records the Strategy used |
| `AttendancePolicy` | — | Behaviour + configuration only; not persisted (its id is stored per record) |
| — | `time_adjustments` | Unchanged (OD-07) |

## 6.3 Inheritance mapping decisions (Bahrami ch. 11)

| Hierarchy | Strategy | Justification |
|---|---|---|
| `User` ← `Teacher`, `Student` | **Table per concrete class** (existing `teachers`, `students`) | Keeps the existing schema and data; the subclasses have different keys (serial id vs USN) and almost no queries span both |
| `MonitoringEvent` ← `CommandEvent`, `AgentEvent` | **Single table with discriminator** (`activity_logs.event_type`) | Both are small, have similar columns, and are shown in one timeline |
| `MonitoringEvent` ← `FileEvent` | **Separate table** (`file_snapshots`) | Large content column; already exists; different indexes |
| Shared identity | `event_id UUID UNIQUE` on both tables | Idempotency per FR-ED-04. Global uniqueness across the two tables is guaranteed by UUID v4 generation, not by a constraint (documented trade-off) |

## 6.4 Change groups (proposed; order fixed, IDs not)

| Group | Change | Reason (traceability) | Risk / precondition |
|---|---|---|---|
| [A] | Migration bookkeeping table + baseline equal to the live schema | FR-AD-01 | Live schema diff first (ASM-08) |
| [B] | `password_hash` on teachers and students; `students.is_active`; **align live `teachers` with the intended DDL**: UNIQUE `login_id`, UNIQUE `email`, NOT NULL `teacher_code`/`login_id`/`name` (live DB lacks them, see `docs/implementation/schema-comparison.md`) | FR-TA-02, FR-SA-04, SEC-02 | Plaintext column retained until all rows are hashed. Alignment precondition verified: 0 duplicates, 0 NULLs |
| [C] | Occurrence lifecycle columns; `CHECK (end_time > start_time)` added `NOT VALID`, validated after cleanup | FR-LM-06/07/08, FR-AT-05; audit B5 | Existing invalid rows must be corrected by the cleanup tool (FR-AD-07) |
| [D] | `lab_participations` | FR-PC-01/03, FR-AT-01 | New table |
| [E] | Connection columns; partial unique index "one open connection per student" | FR-PC-02/04/05/08/13, NFR-REL-08 | Fails if duplicate open rows exist, so run cleanup first |
| [F] | Event columns on `activity_logs` and `file_snapshots`; `event_id` unique | FR-ED-01/04/07/08 | Tables unused today, so low risk |
| [G] | `attendance_records` | FR-AT-05 | New table |
| [H] | Indexes: FKs (`usn`, `participation_id`, `student_lab_id`), time ranges (`active_lab_sessions(start_time, end_time)`), timelines (`(participation_id, occurred_at)`) | NFR-PERF-03/05 | Short locks on small tables |
| [I] *(optional, OD-14)* | Convert legacy `TIMESTAMP` → `TIMESTAMPTZ` with explicit `AT TIME ZONE` | TD-18 | Reinterprets data; backup required |
| [J] *(optional)* | Drop `teachers.password` | SEC-02 | Irreversible; backup required |

All new time columns use `TIMESTAMPTZ`. Legacy columns stay as they are until [I] is decided.

## 6.5 Legacy data interpretation

| Legacy situation | Interpretation in the new model |
|---|---|
| `active_lab_sessions.is_active = FALSE` with `end_time <= start_time` (created by the old cancel path) | `CANCELLED`. The cleanup tool sets `cancelled_at` and repairs the times only if you approve |
| `is_active = FALSE`, valid interval | `ENDED` (early end) |
| `student_lab_sessions` rows without `participation_id` | Legacy connections. Shown read-only; not used for new attendance |
| Several open `student_lab_sessions` rows for one student | Closed by the cleanup tool (dry-run report first) before [E] |
| Flat files in `sessions/` | Kept read-only (OD-15) |
