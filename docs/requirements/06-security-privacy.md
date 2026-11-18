# 6. Security and Privacy Requirements

Each requirement lists the audited weakness it closes and a verifiable acceptance criterion.

## 6.1 Security (SEC)

| ID | Pri | Requirement | Closes | Acceptance criterion |
|---|---|---|---|---|
| SEC-01 | M | The backend shall not start without a configured token-signing secret of at least 32 bytes. No default secret may exist in code | TD-01 / S1 | Start without `JWT_SECRET` → process exits with a clear message; `grep` finds no literal fallback secret |
| SEC-02 | M | Teacher and student passwords shall be stored only as bcrypt hashes (cost ≥ 10). Plaintext teacher passwords are migrated (FR-TA-02, FR-AD-03) | TD-02 / S2 | After migration, `teachers.password_hash` is set for 100 % of rows; no code path compares plaintext once the migration flag is complete |
| SEC-03 | M | Tokens shall carry a role (`teacher` / `student`). Teacher routes reject student tokens and vice versa | new | Student token on a teacher route → 403; teacher token on an agent route → 403 |
| SEC-04 | M | Student tokens shall be bound to one connection and expire at occurrence end + grace. A superseded or closed connection's token is rejected | TD-05 / S4 | Old token after supersede → 401 with code `REVOKED` |
| SEC-05 | M | Identity, participation and connection shall be derived from the token only. Body fields claiming identity are ignored | S4 | Event batch with a foreign `participation_id` in the body is stored under the token's participation |
| SEC-06 | M | No user-supplied value shall be used in a filesystem path. Legacy endpoints, if enabled, accept only positive-integer IDs of existing open sessions | TD-03 / S3 | Inputs `../x`, `1/..`, `-1`, `1;rm` → 400; no file created outside `sessions/` |
| SEC-07 | M | CORS shall allow only configured dashboard origins. Agents (non-browser) are unaffected | S6 | Request with `Origin: http://evil.example` gets no `Access-Control-Allow-Origin` |
| SEC-08 | M | Login endpoints (teacher and student) shall be rate-limited per login ID and per source IP | S8 | 6th failed attempt within 5 min for one login ID → 429; other students on the same IP are unaffected below the IP threshold (OD-13 for values) |
| SEC-09 | M | Error responses shall not expose stack traces, SQL or internal messages. Details are logged server-side with a correlation ID | S7 | Forced DB error → client body contains only `{error, code, correlation_id}` |
| SEC-10 | M | Request bodies shall be size-limited (events ≤ `EVENT_BATCH_MAX_BYTES`, others ≤ 100 KB) and schema-validated | S8 | Oversized → 413; invalid types → 400 |
| SEC-11 | M | All SQL shall be parameterised (no string interpolation of input) | S9 | Code review: no template-literal SQL with request data |
| SEC-12 | M | Legacy endpoints are disabled by default (FR-LG-01) | S3/S4/S5 | With default config the legacy routes return 404 |
| SEC-13 | S | Security-relevant actions shall be logged server-side: logins (success/failure), lab start/end/cancel, supersede, legacy endpoint use | new | Log entries exist for each action in a test run; no password or token values appear in logs |
| SEC-14 | M | Secrets shall never be committed, logged or displayed. Seed data in tracked files shall contain no real credentials | CON-12 | Secret scan of tracked files before the first commit finds none |
| SEC-15 | M | The backend shall bind and be reachable only as configured (host/port). The dashboard origin and backend URL are configuration, not code | ORIG | Values come only from `.env` |

## 6.2 Privacy and monitoring-scope requirements (PRIV)

| ID | Pri | Requirement | Acceptance criterion |
|---|---|---|---|
| PRIV-01 | M | Monitoring shall run only between a successful student login and agent stop, and only during an active occurrence (FR-CM-06) | No events with capture time outside the connection window are stored (server check FR-ED-06) |
| PRIV-02 | M | File monitoring shall be confined to the workspace (FR-SA-08). No files outside it are read | Test: changes outside the workspace produce no events; the agent opens no file handles outside it (inspection) |
| PRIV-03 | M | Interactive prompt input (passwords) shall never be captured (FR-CM-04) | Test: `sudo -k; sudo true`, `read -s x`, `Read-Host -AsSecureString` → typed secret absent from all stored data and local spool |
| PRIV-04 | M | Command-line secrets shall be redacted using documented patterns (FR-CM-05). Redaction is best-effort and documented as such | Table-driven tests: each pattern masked; marker set |
| PRIV-05 | M | The student password shall be held in memory only for the login request, never written to disk or logs. The student token is held in memory only | Inspection of agent data directory after a session: no password or token |
| PRIV-06 | M | Students shall be informed before monitoring starts (FR-SA-06) | NFR-USE-05 |
| PRIV-07 | M | Captured data shall be accessible only to authenticated teachers. There is no student-facing data view | SEC-03 tests |
| PRIV-08 | S | Local agent files (spool, state, diagnostics) shall be created readable only by the student's account where the OS supports it (`0600` on Linux) | `ls -l` check on Linux |
| PRIV-09 | S | The retention period of monitoring events and attendance shall be configurable and documented (value OD-09) | Documented; a purge tool exists if retention < ∞ |
| PRIV-10 | M | The user documentation shall state the monitoring limitations and that the agent is not tamper-proof | Documentation review |

## 6.3 Threat notes (acknowledged, not mitigated in core scope)

| Threat | Status |
|---|---|
| Student disables hooks, kills agent, works outside workspace | Accepted (CON-07). Gaps visible to the teacher as `stale` / `disconnected` status and missing activity |
| Student edits local spool or forges events with their own valid token | Accepted. Events are attributed to that student only; they cannot affect other students (SEC-05) |
| LAN sniffing of credentials or tokens over plain HTTP | Accepted for the demo (CON-13). HTTPS is optional (roadmap Phase 11) |
| Denial of service from a malicious LAN host | Partially mitigated by rate limits and size limits |
