# Phase 4: Golden-Master Changes (review record)

Procedure (decision D10): the approved golden file `backend/test/characterisation/golden/legacy-api.json` is never overwritten directly. Each step records a candidate (`npm run test:update-golden` → `legacy-api.candidate.json`, git-ignored), the differences are reviewed (`npm run golden:diff`), and only after approval is the candidate promoted (`npm run golden:promote -- --approved`) and committed with the step.

Normalisation added in P4-2: random correlation IDs are recorded as `<UUID>` and the timestamp of structured log lines as `"time":"<TIME>"`. The access log is switched off in the golden harness (`ACCESS_LOG=false`). It has its own tests.

## P4-2: central error handling (SEC-09, FR-AD-04, S7)

Changed: **30** of 52 cases · added 0 · removed 0 · unchanged 22.
Only the fields `status`, `body` and `console` changed. SQL queries, parameters, unused scripted results and file effects are identical in all 52 cases. No success response changed.

| Case | Status | Body before → after | New server log line |
|---|---|---|---|
| health db error | 500 → **503** | `{status:"error", message:"connection refused"}` → `{status:"error", error:"Database unavailable", code:"DB_UNAVAILABLE", correlation_id}` | `http.error` with the internal message |
| login malformed json | 400 | Express HTML error page → `{error:"Malformed JSON body", code:"MALFORMED_JSON", correlation_id}` | none (the former `SyntaxError` stack line is gone) |
| start-lab invalid scheduled_start | 500 | `details:"Invalid time value"` removed; `code:"INTERNAL_ERROR"`, `correlation_id` added | `http.error` (RangeError). Becomes 400 in P4-3 |
| start-lab db error, attendance db error, start-session db error | 500 | `details` removed; `code:"INTERNAL_ERROR"`, `correlation_id` added | `http.error` |
| login db error, active-sessions db error, lab/start db error, end-lab db error, current-lab db error, end-session db error | 500 | same `error` text; `code:"INTERNAL_ERROR"`, `correlation_id` added | `http.error` |
| me / active-sessions / start-lab / next-lab without token | 401 | `{error:"Unauthorized"}` + `code:"UNAUTHORIZED"`, `correlation_id` | none |
| me invalid token | 401 | `{error:"Invalid or expired token"}` + `code:"INVALID_TOKEN"`, `correlation_id` (expired tokens: `TOKEN_EXPIRED`) | none |
| login unknown user, login wrong password | 401 | + `code:"INVALID_CREDENTIALS"`, `correlation_id` | none |
| login missing fields, lab/start missing lab_id, time-adjustment missing params, start-lab missing duration, start-session missing login_id, end-session missing id, log-command missing fields, log-file missing fields | 400 | same `error` text + `code:"VALIDATION"`, `correlation_id` | none |
| start-session unknown student / no active lab / duplicate | 404 / 403 / 409 | + `code` `NOT_REGISTERED` / `NO_ACTIVE_LAB` / `SESSION_ALREADY_ACTIVE`, `correlation_id` | none |

Compatibility: `error` is still the first key and its text is unchanged, so the dashboard (`data.error`) and `scripts/start_lab.sh` (`grep -o '"error":"[^"]*"'`) read the same message. `track_files.sh` treats any non-200 health status as unreachable, so 500 → 503 behaves the same.

**Exception (intentional):** requests that match no route return Express's default `404` HTML response ("Cannot <METHOD> <path>") instead of the `{error, code, correlation_id}` envelope. They still carry the security headers and `X-Correlation-Id`. This keeps the existing contract and makes disabled legacy endpoints (P4-4, SEC-12) indistinguishable from non-existent routes. Covered by the golden case `unknown route` and `test/http/error-envelope.test.js`.

P4-2 status: **approved and promoted** (commit `9b127c5`).

---

## P4-3 … P4-8: PENDING APPROVAL (not promoted)

The approved golden file is unchanged since the P4-2 promotion (byte-identical; SHA-256 recorded in the Phase 4 log). The candidates were recorded after every step and reviewed case by case against the previous step's candidate. Until promotion, `npm test` reports exactly these cases (plus the two parent tests) as failures.

Full before/after JSON: [`golden-review/pending-default.md`](golden-review/pending-default.md) and [`golden-review/pending-legacy-enabled.md`](golden-review/pending-legacy-enabled.md).
To approve: `npm run test:update-golden`, then `npm run golden:promote -- --approved` and `npm run golden:promote -- --approved --set legacy-enabled`, then commit.

### Default set: 25 of 52 cases change (27 unchanged, none added or removed)

| Step | Cases | Change | Reason |
|---|---|---|---|
| P4-3 | start-lab now, start-lab scheduled, start-lab db error | SQL text `COALESCE($2::TIMESTAMPTZ, NOW())`; start value moves from the SQL text into parameter `$2` (`null` = now) | S9 / SEC-11. Verified on PostgreSQL (`test/db/repositories.test.js`) |
| P4-3 | start-lab invalid scheduled_start | 500 `INTERNAL_ERROR` → **400 `VALIDATION`**; no server error log | SEC-10 |
| P4-4 | 14 legacy cases (start-session ×6, end-session ×3, log-command ×3, log-file ×2) | → **404** default page; no SQL, no file written (the traversal probe no longer creates `probe_commands.log`); scripted results unused | Legacy endpoints disabled by default (C4, SEC-12, D8) |
| P4-6 | login unknown user / wrong password / success / db error | SQL selects `password_hash` instead of `password`; responses unchanged | SEC-02 (test data: the fictional teacher row now holds a bcrypt hash of the fictional test password) |
| P4-7 | login success (`tokenClaims`), me valid token (`body.teacher`) | claims added: `role: "teacher"`, `sub: "1"`, `iss: "lab-tracker"`, `aud: "lab-tracker-api"` | SEC-03; test token now issued like the real one |
| P4-8 | login unknown user / wrong password / success | console: one `auth.login.failure` / `auth.login.success` JSON line (login ID, IP, correlation ID; no password or token) | SEC-13 |
| P4-8 | start-lab now / scheduled, end-lab with session / nothing to end | console: one `lab.start` / `lab.end` line (teacher ID, lab session ID, status) | SEC-13 |

### New set `legacy-enabled`: 63 cases (no approved file yet)

`LEGACY_STUDENT_API=true` on a 127.0.0.1-only backend copy. Highlights (all asserted during review):
- every legacy-route response carries `Deprecation: true` and `Sunset: Wed, 30 Jun 2027 00:00:00 GMT`; every legacy call logs one `legacy.call` warning;
- 39 rejected `session_id` values (traversal, separators, signs, zero, fractions, exponents, leading zero, arrays, objects, `2147483648`) → 400 `VALIDATION`, no SQL, no file;
- unknown session → 404 `SESSION_NOT_FOUND`; closed → 409 `SESSION_CLOSED`; files are written only as `sessions/8_commands.log` / `sessions/8.log`;
- the unchanged start-session outcomes (404/403/409/200/500), the unknown route, and `current-lab` without deprecation headers.
