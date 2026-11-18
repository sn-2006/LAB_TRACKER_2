# Phase 3 Safety-Net Log (execution of approved steps 1–8)

Date: 2026-11-18. Approvals: D-G1 (subject to D-G4), D-G2, D-G3, D-G5, D-G7, D-B1, D-B2, D-T1, D-T2, plus corrections 1–5.
**No commit has been made.** Git author not configured (awaiting D-G6). Larger backend refactoring not started.

## Step 1: `.gitignore` and `.gitattributes`

- `.gitignore` replaced with the approved version (`phase-3-preparation-report.md` §3.1).
- `.gitattributes` created (§3.2): `*.sh`, `*.sql`, `*.puml` stored as LF; `*.ps1`/`*.cmd` as CRLF.
- Obsolete files **moved** (not deleted) to `archive/` (ignored), checksums verified identical before and after: `a.c`, `dummy.txt`, `frontend/fix.py`, `test_track.sh`, `test_validation2.sh`. `archive/README.md` documents them.
- Local repo setting: `core.autocrlf=false`, so `.gitattributes` alone governs line endings. No user/author settings were made.

## Step 2: seed data (option S1, correction 2)

| Action | Verification |
|---|---|
| Original `db/schema.sql` copied byte-for-byte to the backup folder outside the repo (`LabTrackerBackups/pre-phase3/schema.sql.original`) | 2,771 bytes; its seed part equals the local seed file and its DDL part equals the new `schema.sql` body (script check) |
| Seed block (17 lines) moved **unchanged** to `db/seeds/dev_seed.local.sql` (ignored: `.gitignore:22`) | Byte-identical to the original tail |
| `db/schema.sql` reduced to DDL (8 `CREATE TABLE`) + header comment | `INSERT` present: **no** |
| `db/seeds/dev_seed.example.sql` created: fictional teacher with placeholder password `CHANGE_ME_BEFORE_USE`, college code `1XX` (non-existent), `@example.invalid` emails | Scan: no real data |
| README "PostgreSQL Setup", "Run Backend" and "Teacher Login Example" updated | — |
| Live database | **Not modified** |

## Step 3: JWT fallback removal (correction 1)

`backend/server.js`: `const JWT_SECRET = process.env.JWT_SECRET || '<literal>'` replaced with a required setting (minimum 32 characters). If it is missing or too short, the server prints a fatal message (never the value) and exits with code 1 **before** listening. `backend/.env.example` has a single documented empty `JWT_SECRET=` line (the earlier `YOUR_SECRET_KEY` placeholder line was replaced, not duplicated).

| Verification (actual results) | Result |
|---|---|
| `JWT_SECRET` set to empty | `FATAL: JWT_SECRET is missing or shorter than 32 characters…`, exit 1 |
| `JWT_SECRET` too short | same, exit 1 |
| Secret from `backend/.env` (you added it; present, ≥ 32 chars; value never displayed) | Server started |
| `GET /api/me` without token / with a token signed with the **old literal** | 401 / 401 `Invalid or expired token` |
| `GET /api/me` with a token signed with the configured secret (signed inside a Node process; value never printed) | 200 |

> **Correction (Phase 3 refactoring, 2026-11-18):** the backend started on port 3999 for these checks was **not** actually stopped (the Git Bash `kill` does not terminate Windows Node processes reliably) and kept running, reachable on the LAN, until about 16:20. See the incident record in `phase-3-refactoring-log.md` §4.
| Secret appears in server output | **No** (script check) |
| Old literal anywhere in `server.js` | 0 occurrences |

Behavioural note: the backend still loads `.env` from the **working directory** (unchanged `dotenv` behaviour). Starting it from the repo root instead of `backend/` now fails safely instead of silently using the old literal.

## Step 4: privacy (correction 5)

- Docs de-identified: OS usernames → `<student-a>`/`<student-b>`, personal path → `/Users/<user>`, real-format USN in an artefact name → `<USN>`. Object-diagram USNs → `1XX24CS101..103`. One doc sentence quoting a seed login ID was reworded. 13 replacements in 8 files.
- Re-check: 0 OS usernames, 0 real-format USNs, 0 personal paths in `docs/`. The design consistency validator still reports 0 problems.

## Steps 4–6: Git preparation and staged-content scan

`git init -b main` done. Every excluded path was confirmed with `git check-ignore -v`: `.env` ×3, `lab_users/`, `sessions/`, `scripts/sessions/`, `frontend/dist/`, `node_modules/` ×2, root `package-lock.json`, `db/seeds/dev_seed.local.sql`, `archive/`.

### Currently staged (commit C1 candidate, 20 files)

```
.env.example  .gitattributes  .gitignore  README.md
backend/.env.example  backend/package-lock.json  backend/package.json  backend/server.js
db/schema.sql  db/seeds/dev_seed.example.sql
frontend/index.html  frontend/package-lock.json  frontend/package.json  frontend/vite.config.js
frontend/src/App.jsx  frontend/src/index.css  frontend/src/main.jsx
scripts/config.sh  scripts/start_lab.sh  scripts/track_files.sh
```

Index line endings: `scripts/*.sh` and `db/*.sql` are LF in the index (working copies of the scripts remain CRLF until checkout; Git Bash runs both).
`backend/package.json` is staged **without** the test scripts. The test-script change belongs to C3.

### Scan results (counts only; real values read in memory from ignored files)

| Category | C1 staged (20) | Docs (59) | Test files (6) |
|---|---|---|---|
| Seed teacher password | 0 | 0 | 0 (an earlier coincidental substring match in a fictional test constant was removed) |
| Old JWT literal / live `JWT_SECRET` / `PGPASSWORD` / backend LAN host | 0 / 0 / 0 / 0 | 0 | 0 |
| Seed teacher name/email; student USNs, names, emails | 0 | 0 | 0 |
| Seed student login IDs (word match) | 0 | 5 (all the phrase "Admin CLI": false positive) | 0 |
| Real-format USNs | 0 | 0 | 0 |
| Private IPs | only `192.168.1.100` (documented example in `scripts/config.sh`); lockfile "hits" are version numbers | only the same example (quoted in the report) | 0 |
| Email domains | `example.invalid` only | none | none |

## Step 7: database backup, comparison, test restore

See `schema-comparison.md`. Summary:
- Server is PostgreSQL 18.4 and was read-only for every session.
- Full and schema-only backups are stored outside the repo and verified with a TOC and SHA-256 checksums.
- **Test restore into the separate `lab_tracker_restore_check` succeeded.** All 8 table counts and 26 constraints match. The temporary DB was dropped.
- Differences found: the live `teachers` table lacks UNIQUE (`login_id`, `email`) and 4 NOT NULL constraints. The ER as-is diagram and change group [B] were updated.
- Preconditions for [C] and [E] are met (0 invalid intervals, 0 duplicate open sessions).

## Step 8: golden-master harness and test setup (D-T1, D-T2)

| File | Purpose |
|---|---|
| `backend/test-support/fake-pg.js` | Fake `pg` (records SQL, scripted results; no network) |
| `backend/test-support/backend-harness.js` | Copies backend sources (never `.env`/`node_modules`) to an OS temp dir, links `node_modules` read-only by junction, runs `server.js` in-process with the fake `pg`, a fixed test secret, `TZ=UTC`, and `cwd` = the copy (real `backend/.env` never read). Optional `HARNESS_SOURCE_DIR` for mutation checks |
| `backend/test-support/legacy-api-cases.js` | 52 request cases, fictional data, covering every endpoint (incl. dead and legacy ones and a path-traversal probe confined to the temp copy) |
| `backend/test-support/update-golden.js` | Re-records the golden master (only for reviewed, intended changes) |
| `backend/test/characterisation/legacy-api.golden.test.js` | Compares status, body (tokens verified, then masked), SQL + params, file effects and first-line console output with the golden file |
| `backend/test/characterisation/golden/legacy-api.json` | Golden master recorded from the current backend (with the approved JWT change) |
| `backend/package.json` | `"test": "node --test"`, `"test:update-golden": "node test-support/update-golden.js"`. **No dependencies added** |

| Verification (actual results) | Result |
|---|---|
| `npm test`, 3 consecutive runs | 53 tests (52 cases + parent): **53 pass, 0 fail** each time |
| Initial non-determinism found and fixed in the harness (not in app code) | `undefined` vs `null` params (JSON round-trip); Express stack trace with local paths (first line only) |
| Machine paths in the golden file | 0 |
| Mutation check: copy of `server.js` with one message changed (`HARNESS_SOURCE_DIR`) | Exactly the 2 affected cases fail (`login unknown user`, `login wrong password`); real backend still 53/53 |
| Temp directories left behind / files changed in real `sessions/` or `lab_users/` | 0 / 0 |

## Proposed commit structure (pending your approval)

| Commit | Content | Status |
|---|---|---|
| C1 "Baseline of existing Lab Tracker (sanitised)" | The 20 staged files (+ `test_validation.sh` if D-G4 is approved). Tag `baseline-pre-refactor` | Staged, **not committed** |
| C2 "Project documentation (audit, SRS, design, implementation)" | `docs/**` (59 files) | Not staged |
| C3 "Golden-master characterisation harness" | `backend/package.json` (test scripts), `backend/test-support/*` (4), `backend/test/characterisation/*` (2) | Not staged |
