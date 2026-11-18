# Project Inventory — LAB_TRACKER2

Audit date: 2026-11-18 · Phase 0 (read-only) · No application files were modified.

## Classification legend (used in all audit files)

| Code | Meaning |
|---|---|
| **VERIFIED** | Already implemented and verified (by execution or by direct evidence in code + persisted artefacts) |
| **PARTIAL** | Partially implemented |
| **DEFECTIVE** | Present but defective |
| **MISSING** | Not implemented |
| **UNVERIFIED** | Unable to verify (needs a running DB/backend or a specific OS) |

## How verification was done

| Check | Result |
|---|---|
| `node --check backend/server.js` | Syntax OK |
| `bash -n` on every `.sh` file | Syntax OK |
| `vite build` (output sent to a temp dir, **not** `frontend/dist`) | Builds successfully; output hashes are identical to the committed `frontend/dist/` → `dist` is current with `src` |
| `GET http://localhost:3001/api/health` | Backend **not running** at audit time → API behaviour is inferred from code |
| `file -I` / `md5` on this machine (Git Bash, file-5.48) | `file: unknown option -- I`, `md5: command not found` → confirms tracker platform defect (see monitoring-audit.md) |
| Database | Not queried (rule: no DB access/mutation). Schema evaluated from `db/schema.sql` only |

## Not a git repository

The workspace is **not** under version control. Any modification has no rollback path. See the risks section in `implementation-status.md`.

## Folder structure

```
LAB_TRACKER2/
├── .env                    root env: LAB_BACKEND_URL only (read by scripts/config.sh)
├── .env.example            documents LAB_BACKEND_URL + PG* vars
├── .gitignore              node_modules/, sessions/, .env, *.log
├── README.md               450 lines; describes many features that do not exist (see below)
├── package-lock.json       empty root lockfile (no root package.json)
├── a.c, dummy.txt          empty (0 bytes) stray files
├── test_prompt.sh          ad-hoc experiment (DEBUG-trap logging)
├── test_track.sh           ad-hoc experiment from an OLDER psql-based design
├── test_validation.sh      drives start_lab.sh with a heredoc
├── test_validation2.sh     byte-identical duplicate of test_validation.sh
├── backend/
│   ├── server.js           ENTRY POINT — entire API in one 435-line file
│   ├── package.json        express, pg, jsonwebtoken, bcryptjs, cors, dotenv
│   ├── .env / .env.example PORT, PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE
│   └── node_modules/
├── frontend/
│   ├── index.html          Vite HTML entry
│   ├── src/main.jsx        React ENTRY POINT
│   ├── src/App.jsx         entire UI in one 604-line component
│   ├── src/index.css       403 lines global CSS
│   ├── vite.config.js      default React plugin only
│   ├── fix.py              obsolete one-off patch script (hard-coded macOS path, targets code that no longer exists)
│   ├── .env                VITE_BACKEND_URL
│   ├── dist/               built bundle (current)
│   └── node_modules/
├── db/
│   └── schema.sql          ONLY database file: 8 CREATE TABLEs + seed INSERTs; no migrations
├── scripts/
│   ├── config.sh           loads root .env → BACKEND_URL
│   ├── start_lab.sh        STUDENT ENTRY POINT — session start, rcfile generation, poller, tracker launch
│   ├── track_files.sh      polling file tracker (background process)
│   └── sessions/<USN>_10   leftover artefact of an older design ("script: INSERT: No such file or directory")
├── lab_users/
│   ├── <student-a>/.bash_init    GENERATED rcfile (session 6, hard-coded LAN backend URL)
│   ├── <student-a>/hello.txt     student work file
│   └── <student-b>/.bash_init   GENERATED rcfile (session 47, different LAN backend URL)
└── sessions/
    ├── 6.log               file-tracker log for student session 6
    └── 6_commands.log      command log for student session 6
```

## Purpose of each folder

| Folder | Purpose | Nature |
|---|---|---|
| `backend/` | Express REST API, PostgreSQL access, file-based log storage | Source |
| `frontend/` | React (Vite) teacher dashboard | Source + build output |
| `db/` | DDL + seed data | Source |
| `scripts/` | Student-side Bash client (runs on student machine) | Source |
| `lab_users/` | Per-student working directories (`lab_users/<whoami>/`), created at runtime | **Runtime data** |
| `sessions/` | Per-session command and file logs, written by backend (and by student script locally) | **Runtime data** |

## Entry points

| Component | Entry point | Start command |
|---|---|---|
| Backend | `backend/server.js` | `npm start` / `npm run dev` (nodemon) |
| Frontend | `frontend/src/main.jsx` → `App` in `frontend/src/App.jsx` | `npm run dev` |
| Student client | `scripts/start_lab.sh` | `./scripts/start_lab.sh` |
| DB setup | `db/schema.sql` | `psql -d lab_tracker -f db/schema.sql` |

## Items named in the Phase-0 brief that do NOT exist

> Update 2026-11-18 (ADR-001): Telnet and `welcome.py` are **out of scope** and will not be built. Student authentication, migrations and automated tests are planned. See `revised-implementation-roadmap.md`.


| Expected | Finding |
|---|---|
| Telnet workflow | **MISSING.** No telnet server, `inetd`/`xinetd` config, or Telnet code anywhere. Students run `scripts/start_lab.sh` locally in their own Bash. |
| `welcome.py` | **MISSING.** No such file. The only Python file is `frontend/fix.py`. |
| Student authentication | **MISSING.** Identity is `$(whoami)` sent as plain JSON; no password. |
| Migrations | **MISSING.** Only `db/schema.sql`. |
| Automated tests | **MISSING.** The `test_*.sh` files are manual experiments (see testing-audit.md). |

## Dependencies (declared → installed)

| Package | Declared | Installed |
|---|---|---|
| express | ^4.22.1 | 4.22.1 |
| pg | ^8.20.0 | 8.20.0 |
| jsonwebtoken | ^9.0.3 | 9.0.3 |
| bcryptjs | ^3.0.3 | 3.0.3 (**imported, never used**) |
| cors | ^2.8.6 | 2.8.6 |
| dotenv | ^17.4.2 | 17.4.2 |
| nodemon (dev) | ^3.0.1 | 3.1.14 |
| react / react-dom | ^18.2.0 | 18.3.1 |
| lucide-react | ^0.292.0 | 0.292.0 |
| vite (dev) | ^5.0.0 | 5.4.21 |
| @vitejs/plugin-react (dev) | ^4.2.0 | 4.7.0 |

Runtime on the audit machine: Node v24.18.0, PostgreSQL 18 client tools present.
No TypeScript, no ESLint, no Prettier, no test framework, no Docker, no CI.

## Configuration (variable names only — values not shown)

| File | Variables |
|---|---|
| `.env` (root) | `LAB_BACKEND_URL` |
| `backend/.env` | `PORT`, `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` |
| `frontend/.env` | `VITE_BACKEND_URL` |
| `.env.example`, `backend/.env.example` | Same names as above, placeholder values |

Notable configuration gaps:
- **`JWT_SECRET` is not defined in any .env file** → backend uses the hard-coded fallback in `server.js:17`.
- `PGDATABASE` is **ignored**: `server.js:89-91` hard-codes `database: 'lab_tracker'`.
- `scripts/config.sh:10` uses `export $(grep -v '^#' .env | xargs)` — breaks on values containing spaces/special characters.

## README vs reality

README describes tables `command_logs`, `file_logs`, `attendance_records`, `lab_history` and endpoints `/api/lab-history`, `/api/lab-history/:id`, `/api/students`, `/api/student/:usn/history`, plus "Absent" tracking, history archive and student search. **None of these exist.** The README's teacher login example also does not match the seed data. The README is aspirational, not descriptive.
