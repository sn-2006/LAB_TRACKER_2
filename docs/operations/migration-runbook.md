# Phase 4 Live Rollout Runbook (L1–L8)

**Status: prepared, not executed.** Every step that touches the live database `lab_tracker` (L1, L3, L4, L5, L7) and the deployment (L6) needs a **separate, explicit approval at the time it is run** (decision D12). The rehearsal (L2) needs one too, because it restores a copy of the live data. Steps are run from `backend/` in PowerShell by the operator. Nothing here prints passwords, hashes or `.env` values.

Tools (all in `backend/scripts/`, tested only against `lab_tracker_test` and `lab_tracker_rehearsal_test`):

| Tool | Purpose | Writes? |
|---|---|---|
| `npm run db-backup` | `pg_dump` backup + schema + row counts + SHA-256 + optional restore check | reads the source; writes files outside the repo; restore check uses a `_test` scratch DB |
| `npm run db-rehearsal` | restores a backup into `lab_tracker_rehearsal_test` and runs L3–L7 there | scratch DB only |
| `npm run migrate` | `status`, `plan`, `fingerprint --check` (read-only); `baseline`, `up`, `down` (write) | write commands need `--yes`, and `--backup-verified` for non-`_test` DBs |
| `npm run hash-teacher-passwords` | dry run (read-only), `--apply`, `--clear-plaintext` | as above |
| `npm run set-password` | set/reset one teacher or student password (prompt or `--stdin`) | as above |

All tools require `--database <name>` explicitly. `PGDATABASE` is never used to pick the target.

## Expand/contract order and what still works

| After step | Phase 3 code (current) | Phase 4 code |
|---|---|---|
| L3 baseline, L4 (0001, 0002) | works (additive changes; still reads `teachers.password`) | login fails until L5 (no hashes yet) |
| L5 hashes stored (plaintext kept) | works | works |
| L7 plaintext cleared + 0003 | **cannot log in** (by design) | works |

Code rollback is therefore possible up to L6. After L7, only a restore from the L1 backup brings plaintext back.

---

## L1 Backup (read-only on the live DB)

Precondition: no lab running; dashboard and agents idle.

```powershell
npm run db-backup -- --database lab_tracker --out "<your LabTrackerBackups folder>" --verify-restore lab_tracker_rehearsal_test
```

Expected: `Archive readable: …`, `Restore check passed: 8 tables, row counts identical`, `Backup written: <dir>`.
Verify: `<dir>` contains `lab_tracker.dump`, `lab_tracker.schema.sql`, `row-counts.json`, `SHA256SUMS`. Keep it **outside the repository**; never commit it. The Phase 3B backup stays where it is as the original pre-Phase-3 backup.
Rollback: none needed (read-only).

## L2 Rehearsal on a restored copy (scratch DB only)

```powershell
npm run db-rehearsal -- --dump "<dir>\lab_tracker.dump" --contract
```

Expected: `fingerprint check: matches baseline`, `applied: 0001, 0002`, `Hashed: N`, `Plaintext cleared: N`, `row counts unchanged: yes · teachers N, without hash 0, with plaintext 0`, `REHEARSAL PASSED`, scratch DB dropped.
**Stop** if the fingerprint check reports differences (e.g. a column default created by an older DDL). Then the baseline file must be reviewed, not the live DB changed.

## L3 Baseline (writes only the tracking table)

Read-only pre-checks:
```powershell
npm run migrate -- fingerprint --check --database lab_tracker
npm run migrate -- status --database lab_tracker
```
Expected: `Catalogue matches the 0000 baseline fingerprint.`; tracking table `absent`; all migrations `pending`.

```powershell
npm run migrate -- baseline --database lab_tracker --yes --backup-verified
```
Expected: `baseline recorded: 0000_baseline`. No table except the new `schema_migrations` is touched.
Rollback: `DROP TABLE schema_migrations;` (empty bookkeeping table).

## L4 Migrations 0001 and 0002 (additive)

```powershell
npm run migrate -- plan --database lab_tracker --to 0002 --sql
npm run migrate -- up --database lab_tracker --to 0002 --yes --backup-verified
npm run migrate -- status --database lab_tracker
```
Expected: `applied: 0001_align_teachers`, `applied: 0002_credentials`; status `0000 baseline, 0001 applied, 0002 applied, 0003 pending (manual)`.
On failure each migration rolls back on its own; the message names the failed precondition (no row values).
Rollback: `npm run migrate -- down --database lab_tracker --steps 2 --yes --backup-verified` (allowed only while no hash exists).

## L5 Hash teacher passwords (plaintext kept)

```powershell
npm run hash-teacher-passwords -- --database lab_tracker
npm run hash-teacher-passwords -- --database lab_tracker --apply --yes --backup-verified
```
Expected dry run: `plaintext only (to hash with --apply) … N`. After `--apply`: `Hashed: N · skipped …: 0`, `hash + plaintext … N`.
If `plaintext shorter than 10 characters` is non-zero, plan a password reset with `set-password` after L7.
Rollback: `UPDATE teachers SET password_hash = NULL;` (plaintext still present), or restore L1.

## L6 Deploy the Phase 4 backend and smoke test

1. `backend/.env`: `JWT_SECRET` (already set), optionally `CORS_ORIGINS` if the dashboard is opened via the LAN address (see `backend/.env.example`). Leave `LEGACY_STUDENT_API` unset/false.
2. Start the backend (`npm start` in `backend/`). Expected banner unchanged; no `legacy.enabled` warning.
3. Read-only smoke checks from the teacher laptop: `GET /api/health` → 200; `GET /api/current-lab` → 200; `POST /api/start-session` → 404 (legacy disabled).
4. Teacher logs in on the dashboard (by you). Expected: success; server log shows `auth.login.success`. Existing browser sessions are logged out once (old tokens have no role claim): intended.
5. Stop the backend after the check if the lab is not in use; confirm no `node server.js` process remains.
Rollback: stop the Phase 4 backend and start the `phase3-complete` code (works until L7).

## L7 Clear plaintext passwords and forbid them (irreversible except by restore; decision D4)

Separate approval required. Precondition: L6 teacher login succeeded.
```powershell
npm run hash-teacher-passwords -- --database lab_tracker --clear-plaintext --yes --backup-verified
npm run migrate -- up --database lab_tracker --to 0003 --yes --backup-verified
```
Expected: `Plaintext cleared: N · not cleared (hash does not verify): 0`; `applied: 0003_forbid_plaintext`.
If any row is "not cleared", stop: that teacher's hash does not match the stored plaintext.
Rollback: constraints only (`migrate down`); plaintext values can be recovered only by restoring L1.

## L8 Post-checks (read-only)

```powershell
npm run migrate -- status --database lab_tracker
npm run hash-teacher-passwords -- --database lab_tracker
```
Expected: `0000 baseline`, `0001–0003 applied`; `hash only … = teachers total`, all other counts 0.
Compare table row counts with `row-counts.json` from L1 (only `schema_migrations` is new).
Record the results in `docs/implementation/phase-4-security-log.md`.

## Rollback summary

| Problem found at | Action |
|---|---|
| L2 rehearsal fails | Do not start L3. Investigate; nothing live changed |
| L3/L4 | `migrate down` (L4) / drop `schema_migrations` (L3); Phase 3 code keeps working |
| L5 | clear `password_hash`, or restore L1 |
| L6 | stop Phase 4 backend, run `phase3-complete` code |
| L7/L8 | restore the L1 backup into `lab_tracker` (see `backup-restore.md`), then repeat from L3 |
