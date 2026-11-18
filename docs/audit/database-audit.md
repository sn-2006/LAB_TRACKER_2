# Database Audit

**Engine:** PostgreSQL (client tools v18 present on audit machine).
**Source of truth:** `db/schema.sql` only (84 lines). There are **no migrations**, no versioning table, and no separate seed file. Seeds are mixed into the DDL.
**Live DB:** not inspected (Phase-0 rule). The live schema may differ from `schema.sql`; this is **UNVERIFIED**.

## Tables

| Table | PK | Columns | FKs | Used by backend? |
|---|---|---|---|---|
| `students` | `usn TEXT` | name, login_id UNIQUE, clg_email | — | Yes |
| `teachers` | `teacher_id SERIAL` | teacher_code UNIQUE NOT NULL, login_id UNIQUE NOT NULL, password NOT NULL, name NOT NULL, email UNIQUE | — | Yes (login) |
| `lab_sessions` | `lab_id SERIAL` | lab_name, teacher_id, start_time, end_time, is_active | teacher_id → teachers | Only via dead `/api/lab/start|stop`; row `1` is used as a hard-coded constant |
| `active_lab_sessions` | `lab_session_id SERIAL` | lab_id, start_time, end_time, is_active | lab_id → lab_sessions | Yes (core scheduling) |
| `student_lab_sessions` | `student_lab_id SERIAL` | usn, lab_id, login_time, logout_time, session_log_file_path | usn → students, lab_id → lab_sessions | Yes |
| `activity_logs` | `activity_id SERIAL` | student_lab_id, command, output, timestamp | → student_lab_sessions | **Never used** |
| `file_snapshots` | `file_id SERIAL` | student_lab_id, file_name, content, hash, timestamp | → student_lab_sessions | **Never used** by the current code (only the legacy `test_track.sh`) |
| `time_adjustments` | `adjustment_id SERIAL` | usn, lab_id, new_start_time, new_end_time, reason | usn → students, lab_id → lab_sessions | Written by dead endpoint, never read |

## Relationships (as declared)

```
teachers 1───* lab_sessions 1───* active_lab_sessions
                     │
                     └──────* student_lab_sessions *───1 students
                                   │
                                   ├──* activity_logs   (unused)
                                   └──* file_snapshots  (unused)
students 1───* time_adjustments *───1 lab_sessions      (unused)
```

**Modelling defect:** `student_lab_sessions` references `lab_sessions` (the *course/lab definition*) instead of `active_lab_sessions` (the *occurrence*). A student's join is therefore not linked to the session occurrence they attended. Attendance and history have to be reconstructed by timestamp overlap (`server.js:308-323`). The naming makes this worse: `lab_sessions` acts as a lab definition, and `active_lab_sessions` holds every session, including ended ones.

## Constraints and indexes

- Only PK and UNIQUE indexes exist. **No indexes on FK columns** (`student_lab_sessions.usn`, `.lab_id`, `activity_logs.student_lab_id`, ...) and none on time columns used in range queries (`active_lab_sessions.start_time/end_time`, `student_lab_sessions.logout_time`).
- **No `NOT NULL`** on most business-critical columns: `students.name`, `students.login_id`, `active_lab_sessions.start_time/end_time`, `student_lab_sessions.usn/lab_id/login_time`.
- **No `CHECK` constraints:** nothing enforces `end_time > start_time` or `logout_time >= login_time`. Backend defect B5 can actually write `end_time < start_time`.
- **No uniqueness for "one open session per student":** a partial unique index `ON student_lab_sessions(usn) WHERE logout_time IS NULL` is missing, which allows the race in B8.
- **No exclusion constraint** preventing overlapping active lab sessions.
- No `ON DELETE` behaviour specified (defaults to `NO ACTION`).
- No audit columns (`created_at`, `created_by`) on core tables.

## Data-type issues

- All times are **`TIMESTAMP` (without time zone)**. The backend inserts `TIMESTAMPTZ` / `NOW()` and the `pg` driver parses `TIMESTAMP` as **Node-process local time**. If the DB server's `TimeZone` and the Node host's TZ differ, start/end times, elapsed timers and attendance windows shift. Use `TIMESTAMPTZ`.
- `teachers.password` stores plaintext (seeded on `schema.sql:70`). It should be a hash column.
- `session_log_file_path` stores an absolute filesystem path of the server host, which is not portable.

## Seed-data issues (`schema.sql:69-85`)

- Plaintext teacher credential in the DDL file.
- Two students share the same display name; one uses a generic administrative-sounding login ID.
- Seeds use `CURRENT_TIMESTAMP ± interval`, so re-running the file at a different time produces different data. There is no idempotency (`ON CONFLICT`), so re-running fails on PK/UNIQUE conflicts.
- The FK `lab_sessions.teacher_id = 1` assumes SERIAL starts at 1.
- README's example teacher credentials do not match the seed.

## Data integrity risks (summary)

| Risk | Cause |
|---|---|
| Orphaned "open" student sessions | No auto-close on lab expiry (B6) and no DB constraint/trigger |
| Invalid intervals | No CHECK constraints combined with the `end-lab` defect (B5) |
| Duplicate open sessions | No partial unique index; non-atomic check-then-insert |
| Attendance ambiguity | Student sessions not linked to the lab occurrence |
| Monitoring data not in DB | Commands/files live only in `sessions/*.log` flat files, which have no referential integrity, backups or query capability |
| Schema drift | No migrations, so the live DB cannot be reconciled with code |

## Classification

| Item | Status |
|---|---|
| Schema DDL | PARTIAL (valid SQL, weak constraints) |
| Migrations | MISSING |
| Seed scripts | DEFECTIVE (non-idempotent, plaintext secret) |
| Activity/file persistence in DB | MISSING (tables exist, unused) |
| Live DB matches schema.sql | UNVERIFIED |
