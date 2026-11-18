# Testing Audit

## Summary

> **Update (Phase 3, 2026-11-18):** a dependency-free golden-master characterisation suite now exists (`backend/test/characterisation/`, run with `cd backend && npm test`): 52 API cases against a fake `pg` in a temporary copy. Results are in `docs/implementation/phase-3-safety-net-log.md`. Database-backed integration tests remain deferred (OD-17).

There is **no automated test suite**. Neither `package.json` defines a `test` script; there is no Jest, Vitest, Mocha, Supertest, Playwright, or Bats. The four root-level `test_*.sh` files are manual experiments, not tests. None asserts anything.

**No test was claimed as passing.** What was actually executed during this audit:

| Executed | Result |
|---|---|
| `node --check backend/server.js` | pass (syntax only) |
| `bash -n` on all shell scripts | pass (syntax only) |
| `vite build` into a temp directory | pass. Bundle identical to `frontend/dist/` |
| `file -I` and `md5` on audit machine | **fail**: confirms tracker platform defect |
| Backend runtime / API calls | not possible: backend not running; DB not touched by rule |

## Existing test scripts

| File | What it actually does | Assertions | Side effects / risks | Verdict |
|---|---|---|---|---|
| `test_prompt.sh` | Experiments with `PROMPT_COMMAND` + `DEBUG` trap writing commands to `test.log` | none | Creates `test.log` in cwd | Exploration script; obsolete |
| `test_track.sh` | One iteration of an **old** tracker that queries `file_snapshots` via `psql` | none (prints) | **`rm -f lab_users/<student-b>/*`** deletes a student's files; needs local DB; macOS-only (`file -I`, `md5`) | Obsolete and destructive. Do not run |
| `test_validation.sh` | Feeds a heredoc into `start_lab.sh` (touch/echo/rm with sleeps) | none | Creates a **real** student session and log files against the configured backend; requires an active lab | Manual end-to-end smoke script |
| `test_validation2.sh` | Byte-identical copy of `test_validation.sh` | none | same | Duplicate |

Note: `test_validation*.sh` pipe stdin into `start_lab.sh`, which runs `bash --rcfile` non-interactively. The rcfile (and therefore the DEBUG-trap command logging) is **not loaded** for non-interactive shells, so these scripts cannot exercise command monitoring.

## Coverage gaps (everything is missing)

**Backend unit/integration**
- Login success/failure, token expiry, missing/invalid token
- `start-lab` now vs scheduled, invalid duration, overlap
- `end-lab` for running vs scheduled sessions (would expose defect B5)
- `start-session`: unknown student, no active lab, duplicate (409), concurrent join race
- `end-session` ownership
- `log-command` / `log-file` path-traversal rejection (would expose S3)
- `attendance` correctness across multiple sessions
- Timezone behaviour (`TIMESTAMP` vs `TIMESTAMPTZ`)

**Database**
- Schema applies cleanly on an empty DB; seed idempotency; constraint behaviour

**Frontend**
- `parseFileLogs` (pure function, easy to unit test: duplicate basenames, missing END marker, interleaving)
- Login/logout flow, 401 handling, schedule-form defaults (UTC date bug)

**Student client / monitoring**
- Tracker on Linux/macOS/Git Bash (would expose platform defect)
- Command logging produces clean (unquoted) commands
- Session termination actually closes the student shell
- Cleanup on abnormal exit

**Non-functional**
- Load: N students × M dashboards polling `/api/active-sessions`
- Security: auth bypass, spoofed `login_id`, forged JWT with fallback secret

## Testability obstacles

- Backend is not importable for testing: `server.js` calls `app.listen` at import time and creates a global `Pool`. No `module.exports = app`.
- Business logic is embedded in handlers, so it cannot be unit-tested without HTTP + DB.
- Filesystem paths hard-coded relative to `__dirname`.
- Frontend logic lives inside one component (`parseFileLogs` isn't exported).
- Shell scripts rely on global state (`whoami`, cwd, `.env`) and network.
