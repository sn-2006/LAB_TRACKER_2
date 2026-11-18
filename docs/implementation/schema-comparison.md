# Live Database vs `db/schema.sql`: Comparison Report (Phase 3B)

Date: 2026-11-18 · Database: `lab_tracker` on PostgreSQL **18.4** (server = client tool version), server `TimeZone = Asia/Calcutta`.
All queries ran in sessions forced read-only (`default_transaction_read_only = on`, verified `transaction_read_only = on`). **The live database was not modified.** No row data is reproduced here; only structure and aggregate counts.

## 1. Backup (D-B1, D-B2)

| Step | Result |
|---|---|
| B2 full logical backup (`pg_dump -Fc --no-owner --no-privileges`) | OK. Stored **outside the repository** in the user's `LabTrackerBackups\<timestamp>\` folder |
| B3 schema-only dump | OK (same folder) |
| B4 archive readable (`pg_restore --list`) | OK: 62 TOC entries (8 tables, 8 table-data, 7 sequences, 10 PK/UNIQUE, 8 FK). SHA-256 checksums written (`SHA256SUMS`) |
| B5 test restore into separate temporary DB `lab_tracker_restore_check` | OK: restore with `--exit-on-error` succeeded. Row counts of all 8 tables and constraint count (26) identical to live. Temporary DB **dropped** afterwards (verified absent) |
| Original `db/schema.sql` (with seeds) | Copied byte-for-byte to `LabTrackerBackups\pre-phase3\schema.sql.original` before the seed split |

## 2. Structural comparison

| Aspect | `schema.sql` | Live | Match |
|---|---|---|---|
| Tables | 8 | 8 (same names) | ✅ |
| Columns | 44 | 44 (same names and types) | ✅ |
| Foreign keys | 8 | 8 | ✅ |
| Primary keys | 8 | 8 | ✅ |
| UNIQUE constraints | 4 (`students.login_id`, `teachers.teacher_code`, `teachers.login_id`, `teachers.email`) | 2 (`students.login_id`, `teachers.teacher_code`) | ❌ |
| NOT NULL (non-PK) | `teachers.teacher_code`, `login_id`, `password`, `name` | none | ❌ |
| Secondary indexes | none | none (only PK/UNIQUE indexes) | ✅ |
| Views / triggers / functions | none | none | ✅ |
| Extensions | — | `plpgsql` only (default) | ✅ |

### 2.1 Differences found (all in `teachers`)

| # | Difference | Impact |
|---|---|---|
| D1 | `teachers.login_id` has **no UNIQUE** constraint in live | Duplicate teacher logins are possible; `/api/login` takes the first matching row (`server.js` login handler) |
| D2 | `teachers.email` has **no UNIQUE** constraint in live | Duplicate emails possible |
| D3 | `teachers.login_id`, `password`, `name`, `teacher_code` are **nullable** in live | A teacher row without a password could exist |

Interpretation: the live `teachers` table was created from an earlier version of the DDL than the one in the repository. **The live database is the source of truth for the migration baseline (change group [A]).**

## 3. Aggregate integrity counts (preconditions for the change groups in `docs/design/06-data-design.md`)

| Check | Count | Consequence |
|---|---|---|
| Rows: teachers / students / lab_sessions | 1 / 3 / 1 | Small dataset |
| Rows: active_lab_sessions / student_lab_sessions | 17 / 6 | — |
| Rows: activity_logs / file_snapshots / time_adjustments | 0 / 0 / 0 | Confirms audit: monitoring tables unused, time adjustments never used |
| Students with > 1 open session | **0** | [E] partial unique index can be created without cleanup |
| Open student sessions (logout NULL) | 1 | Ghost open session (TD-12 evidence); no lab is active. Cleanup tool closes it (dry run first) |
| Occurrences with `end_time <= start_time` | **0** | [C] CHECK can be added and validated directly |
| Occurrences with NULL start/end | 0 | — |
| Occurrences with `is_active = false` | 9 | Interpreted as ENDED early (`06-data-design.md` §6.5); none invalid, so no CANCELLED inference needed |
| Overlapping occurrence pairs among `is_active = true` | **10** | Evidence of audit B2 (no overlap check). Past data only; the new overlap validation applies to new occurrences. **No exclusion constraint** on historic rows |
| Student sessions with `lab_id <> 1` | 0 | Confirms the hard-coded lab assumption |
| Student sessions with `logout < login` | 0 | — |
| Teachers: duplicate `login_id` groups / duplicate `email` groups | 0 / 0 | D1/D2 can be fixed by adding UNIQUE without data changes |
| Teachers: NULL in login_id/password/name/teacher_code | 0 | D3 can be fixed by adding NOT NULL without data changes |
| Teachers: password already bcrypt-formatted | 0 | All passwords are plaintext. [B] migration + hashing CLI needed (Phase 4) |
| Students: NULL login_id | 0 | — |

## 4. Verification of the proposed ER design

- `diagrams/er-as-is.puml` was updated to the **live** `teachers` definition (nullable columns, no UNIQUE on `login_id`/`email`).
- `diagrams/er-to-be.puml` and `06-data-design.md` gain one requirement: **align `teachers` with the intended DDL** (UNIQUE `login_id`, UNIQUE `email`, NOT NULL `teacher_code`/`login_id`/`name`, plus `password` or `password_hash`), added to change group [B]. The precondition is met (0 duplicates, 0 NULLs).
- All other class→table mappings in `06-data-design.md` §6.2 hold against the live schema.

## 5. Migration requirements (derived; nothing written or executed in Phase 3)

| Change group | Precondition status |
|---|---|
| [A] baseline | Use the **live** schema (this report) as baseline, not `schema.sql` |
| [B] credentials + teachers alignment | Ready (0 duplicates/NULLs). Plaintext → hash conversion needs the Phase 4 CLI |
| [C] occurrence lifecycle + CHECK | Ready (0 invalid intervals) |
| [D] participations | Ready (new table). Historic sessions stay unlinked (legacy) |
| [E] connection columns + one-open index | Ready (0 duplicates). The 1 ghost session should be closed by the cleanup tool for correct dashboards, not for the index |
| [F] event columns | Ready (tables empty) |
| [G] attendance | Ready (new table) |
| [H] indexes | Ready (tiny tables) |
| [I] TIMESTAMPTZ (optional) | Server TZ is `Asia/Calcutta`; conversion must use `AT TIME ZONE 'Asia/Calcutta'` |
