# Database Backup and Restore

Backups contain student data and credentials. They are stored **outside the repository** (the backup tool refuses an output folder inside it) and are never committed. Run commands from `backend/`. Connection settings come from `backend/.env` and are never printed.

## Backup

```powershell
npm run db-backup -- --database lab_tracker --out "<backup folder outside the repo>" --verify-restore lab_tracker_rehearsal_test
```

Produces `<out>/lab_tracker-<timestamp>/` with:

| File | Content |
|---|---|
| `lab_tracker.dump` | full logical backup (`pg_dump -Fc --no-owner --no-privileges`) |
| `lab_tracker.schema.sql` | schema only, for review |
| `row-counts.json` | exact rows per table at backup time |
| `SHA256SUMS` | checksums of the three files |

Verification done by the tool: the archive is readable (`pg_restore --list`); with `--verify-restore`, the dump is restored into the scratch database (name must end in `_test`), row counts are compared with the source, and the scratch database is dropped.

Manual integrity check later: compare `SHA256SUMS` with `Get-FileHash -Algorithm SHA256 <file>`.

## Restore (destructive: replaces the target database)

Only with explicit approval. Restoring over `lab_tracker` discards every change made after the backup.

```powershell
# 1. stop the backend; confirm no node server.js process remains
# 2. recreate the database and restore (psql/pg_restore from PostgreSQL's bin directory)
dropdb lab_tracker
createdb lab_tracker
pg_restore --exit-on-error --no-owner --no-privileges -d lab_tracker "<dir>\lab_tracker.dump"
# 3. verify
npm run migrate -- status --database lab_tracker
```

Compare row counts with `row-counts.json`. A backup taken before L3 has no `schema_migrations` table, so `status` shows the tracking table as absent. That is expected.

## Test restore without touching live

```powershell
npm run db-rehearsal -- --dump "<dir>\lab_tracker.dump"
```

Restores into `lab_tracker_rehearsal_test`, runs the migration steps there, and drops it.
