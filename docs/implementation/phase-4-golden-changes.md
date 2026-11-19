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
