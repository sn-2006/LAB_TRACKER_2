# Phase 4: Database Migrations, Authentication and Security (implementation log)

Dates: 2026-11-18 to 2026-11-19. Plan and decisions D1–D13: approved before implementation.
Scope (D1): migration framework, live-schema baseline, change groups [A] + [B]; authentication and security hardening. Groups [C]–[H] stay in Phase 5; student login and connection-bound tokens in Phase 6.
**The live database `lab_tracker` was not touched** (§6). No live rollout step (L1–L8) was executed.

## 1. Commits (on `main`, after tag `phase3-complete` → `f3406d4`)

| Step | Commit | Message |
|---|---|---|
| P4-1 | `87d883c` | Harden backend configuration, database pool and shutdown |
| P4-2 | `9b127c5` | Add central error handling, CORS allow-list and security headers (golden promoted, approved) |
| P4-3 | `0ead92a` | Validate request input types and parameterise start-lab SQL |
| P4-4 | `ae7d8a8` | Disable legacy student endpoints by default and block log-path traversal |
| P4-5 | `0026775` | Add versioned migration runner with live-schema baseline and credential migrations |
| P4-6 | `5165b70` | Verify teacher passwords against bcrypt hashes and add password admin tools |
| P4-7 | `5fa355d` | Pin token algorithm, add role, issuer and audience claims, and enforce the teacher role |
| P4-8 | `c4779ab` | Rate-limit teacher logins and log security events |
| P4-9 (prep) | `9715aae` | Add tested backup and rehearsal tools and the live rollout runbook |
| P4-10 | (this commit) | Documentation |

Author/committer on every commit: the configured project identity. No AI attribution. No Git remote.

## 2. Security defects closed

| Defect | Requirement | Fix | Step | Tests |
|---|---|---|---|---|
| TD-01/S1 fallback JWT secret | SEC-01, FR-AD-05 | mandatory ≥ 32-char secret; all settings validated at startup; HS256 pinned; `iss`/`aud`/`role` | P4-1, P4-7 | `test/config`, `test/security/token.test.js` |
| TD-02/S2 plaintext passwords | SEC-02, FR-TA-02 (amended, D3-A), FR-AD-02/03 | bcrypt (cost ≥ 10) only; no plaintext comparison anywhere; hashing + reset tools; migrations 0002/0003 | P4-5, P4-6 | `test/security/password-hasher`, `auth-service`, `test/static/no-plaintext-password`, `test/db/password-tools` |
| TD-03/S3 path traversal | SEC-06 | strict positive-integer IDs; paths confined to `sessions/` (reads and writes) | P4-4 | `test/security/path-traversal`, legacy-enabled golden (39 probes) |
| S4/S5/TD-05 open legacy endpoints | SEC-12, FR-LG-01/02, D8 | off by default; loopback-only when on; open-session check; Deprecation/Sunset; per-call warning | P4-4 | `test/security/legacy-flag`, both golden sets |
| S6 open CORS | SEC-07, D7 | `CORS_ORIGINS` allow-list (default `http://localhost:5173`) | P4-2 | `test/http/cors-and-headers` |
| S7 error leakage | SEC-09, FR-AD-04 | central handler, `{error, code, correlation_id}`, details only in server log; health 503 | P4-2 | `test/http/error-envelope`, `test/static/error-leak` |
| S8 limits/validation/headers | SEC-10 | explicit 100 KB body limit (JSON 413), typed input validation, security headers | P4-2, P4-3 | `test/http/*`, `test/validation` |
| S8 no rate limit | SEC-08, OD-13 → D6 | 5 failures / 5 min per login ID (also blocks the correct password), 100 / 5 min per IP | P4-8 | `test/security/rate-limit` |
| S9 SQL interpolation | SEC-11 | parameterised; static check over `src/` | P4-3 | `test/static/sql-safety`, `test/db/repositories` (real PostgreSQL) |
| No security logging | SEC-13 | access log + `auth.login.*`, `lab.start/end`, `legacy.*` events; no secrets | P4-2, P4-8 | `test/http/access-log`, `test/security/security-log` |
| TD-37 exit on pool error | availability | logged, no exit; graceful shutdown | P4-1 | `test/infrastructure` |
| TD-38 PGDATABASE ignored | SEC-15 | honoured; `HOST` configurable | P4-1 | `test/config` |
| TD-42 no migrations; live `teachers` drift (D1–D3) | FR-AD-01, [A], [B] | runner (transactions, advisory lock, checksums, fingerprinted baseline); 0001 aligns `teachers` | P4-5 | `test/db/migrations` (15 tests) |
| Seed credential in tracked file | SEC-14 | example seed holds a hash of an unknown random value; password set by tool | P4-10 | manual check on a fresh test DB |

## 3. Migrations

| ID | Content | Reversible | Notes |
|---|---|---|---|
| 0000_baseline | live-equivalent DDL (`teachers` without UNIQUE/NOT NULL) | no | on live: `migrate baseline` records it after a catalogue fingerprint match (`0000_baseline.fingerprint.json`: 8 tables, 44 columns, 8 PK, 2 UNIQUE, 8 FK = the live counts in `schema-comparison.md`) |
| 0001_align_teachers | UNIQUE login_id/email; NOT NULL teacher_code/login_id/name | yes | precondition check, atomic |
| 0002_credentials | `teachers.password_hash`, `students.password_hash`, `students.is_active`; hash-format and has-credential CHECKs | yes, only while no hash exists | additive; Phase 3 code keeps working |
| 0003_forbid_plaintext | `password_hash NOT NULL`, `CHECK (password IS NULL)` | constraints only | **manual**: applied only with `--to 0003`, after `--clear-plaintext` (D4, L7) |

Verified on `lab_tracker_test` (2026-11-19): `migrate up` → 0000–0002 applied, 0003 `pending (manual)`; `plan --to 0003` → only 0003.

## 4. Tests and checks (final run)

| Suite | Result |
|---|---|
| `npm test` | **236 tests: 209 pass, 27 fail.** All 27 failures are golden-master cases awaiting approval: 25 default-set cases + 2 parent tests (the legacy-enabled set has no approved file yet). No other test fails |
| Same suite against the reviewed candidates (`GOLDEN_PATH`) | golden tests pass |
| `npm run test:db` (PostgreSQL, `lab_tracker_test` + `lab_tracker_rehearsal_test`) | **34 / 34 pass** |
| Coverage of security modules (unit/HTTP tests) | 92–100 % lines each (`password-input.js` hidden prompt needs a TTY: covered only via `--stdin`) |
| Static/security checks S1–S8, SEC1–SEC6, GIT1–GIT4 | all pass: no SQL in routes; no req/res below routes; pure domain; files ≤ 400 lines; `node --check` 107 files; dependencies and lockfile unchanged; approved golden unchanged since P4-2; frontend and `scripts/` unchanged; `.env` secret values absent from all tracked files; hashes only in the two intended fixtures; every `jwt.verify` pins algorithms; no `cors()` without origins; no fallback secret; single identity, no AI attribution, no remote |

## 5. Golden master

P4-2 changes: approved and promoted. P4-3…P4-8 changes and the new `legacy-enabled` set: **pending approval**. See `phase-4-golden-changes.md` and `golden-review/`. Approved golden file `legacy-api.json` (unchanged since `9b127c5`), SHA-256 `aabb53f6e787419e686c34ad541eed8adb651f7467fb0adee13c852000fde8ef`. (The Phase 3 file, before the P4-2 promotion, was `bf60dca6…0231a20`.)

## 6. Live database untouched: evidence

- Every database connection in Phase 4 went to `lab_tracker_test`, `lab_tracker_rehearsal_test` (both approved, D2) or the `postgres` maintenance database (only to create/drop those two). The test helper refuses names not ending in `_test`.
- Every attempt to target `lab_tracker` (guard tests) was refused **before** a connection was opened (`--backup-verified` missing); tests assert the absence of the "Target database" line.
- No backend server was started with the real `backend/.env` in Phase 4. HTTP tests run in-process on 127.0.0.1 with a fake pool. At the end: no `node server.js` process, nothing listening on 3001/3999.
- `backend/.env` was read only to (a) validate it against the new rules (P4-1, names/booleans printed) and (b) obtain connection settings for the test databases; it was not modified.
- No read-only verification query was run against `lab_tracker` either (not requested). It can be done as the first part of L1/L3.

## 7. Deviations from the plan

| # | Deviation | Reason |
|---|---|---|
| V4-1 | `scripts/set-password.js` (teachers and students) instead of `set-student-password.js`; teacher reset refused while plaintext exists | teacher recovery path needed for rollback; keeps D4 (plaintext cleared only by the verifying tool) |
| V4-2 | New setting `ACCESS_LOG` (default true); off inside the golden harness | keeps golden recordings focused; access log has its own tests |
| V4-3 | Token role values `teacher`/`student` (API spec) while the domain enum uses `TEACHER`/`STUDENT`; mapped in `TokenService` | API spec is the contract; `User.toClaims` is not used yet |
| V4-4 | Input bounds not in the plan: login_id ≤ 128, password ≤ 1024 chars (400); passwords > 72 bytes never verify; `duration` ≤ 1440 min | bcryptjs silently truncates at 72 bytes (verified); business limit 480 min stays Phase 6 |
| V4-5 | Legacy requests from non-loopback addresses get the default 404 even when the flag is on | defence in depth for D8 |
| V4-6 | Legacy `end-session` on a closed session → 409 (was a silent re-close); unknown → 404 | FR-LG-02 "existing open session" |
| V4-7 | `Sunset: Wed, 30 Jun 2027 00:00:00 GMT` | placeholder until stage R3 is scheduled |
| V4-8 | Health 503 body has `error` besides `status` and `code` | uniform envelope |
| V4-9 | Golden test inputs changed: fictional teacher row holds a bcrypt hash; the test token carries role/iss/aud/sub | required by P4-6/P4-7; responses reviewed |
| V4-10 | Three existing tests adjusted (assertions unchanged): body-size test pads an ignored field; envelope tests run with the legacy flag on; the expired-token test carries iss/aud | consequences of P4-3/P4-4/P4-7 |
| V4-11 | Rehearsal tooling tested on a synthetic live-like database (0000 schema, fictional rows), not on a real backup | L1/L2 not approved yet |
| V4-12 | `CREATE/DROP DATABASE` and table-name queries in the backup, rehearsal and test helpers interpolate identifiers | identifiers cannot be bound; only validated `_test` names or catalogue names (quoted) are used; the static SQL check covers `src/` |
| V4-13 | FR-TA-02 amended; seed example uses a hash of an unknown random value | D3 option A; SEC-14 |
| V4-14 | Phase 4 commits after P4-2 contain golden tests that fail until the pending changes are approved | consequence of "no golden promotion without approval"; every other test passes in every commit |
| V4-15 | Unknown routes keep Express's default 404 (no envelope) | documented exception (API spec, golden-changes record) |

## 8. Remaining defects (not in Phase 4 scope)

TD-04/S5 student authentication and connection-bound tokens (Phase 6); legacy endpoints impersonable when enabled; TD-08 token in `localStorage` (frontend); no server-side token revocation (stateless JWT, logout is client-side); B1–B8, TD-12, TD-13, TD-34 business logic and polling (Phase 6/9); plain HTTP on the LAN (CON-13, optional Phase 11, so no HSTS); in-memory rate limiter (TD-50); `GET /api/current-lab` stays public and returns the full occurrence row; dead endpoints kept (OD-07); a login ID typed by mistake into the password field's place can appear in the log (login IDs are logged, truncated to 64 characters).

## 9. Risks for the rollout

| Risk | Mitigation |
|---|---|
| Live catalogue differs from the baseline fingerprint (e.g. older column defaults) | L2 rehearsal and `fingerprint --check` stop before any change |
| Teacher cannot log in after deployment | L5 before L6; plaintext kept until L7; Phase 3 code works until L7 |
| `start_lab.sh` stops working when Phase 4 runs (legacy off) | intended (C4); agent arrives in Phases 6–8 |
| Existing dashboard sessions logged out once (tokens without role) | intended; documented in the runbook |
| Lockout of a teacher by repeated wrong logins from the LAN (5 min) | window short; events logged; limits configurable |
| Weak existing teacher passwords are hashed as they are | dry run reports passwords shorter than 10 characters; reset with `set-password` |

## 10. Pending approvals

1. Promotion of the golden candidates (default set, 25 changes; new legacy-enabled set, 63 cases).
2. Live rollout L1–L8, each separately (`docs/operations/migration-runbook.md`).
