# API Specification (design level)

Base URL: `http://<teacher-LAN-IP>:3001`. JSON over HTTP (CON-05, CON-13).
Auth: `Authorization: Bearer <JWT>`. Claims: `role` (`teacher` | `student`), `sub`. Student tokens also carry `participation_id`, `connection_id`, `lab_session_id` and `exp` (lab end + grace).
Error body (all endpoints): `{ "error": "<human message>", "code": "<MACHINE_CODE>", "correlation_id": "<uuid>" }` (SEC-09). The correlation ID is also sent as the `X-Correlation-Id` header on every response.
**Exception (intentional, Phase 4):** a request that matches no route gets Express's default `404` HTML response ("Cannot <METHOD> <path>"), not the envelope. It still carries the security headers and `X-Correlation-Id`. This keeps the existing contract and makes disabled legacy endpoints (§7.3) indistinguishable from non-existent routes.
**Implemented in Phase 4:** teacher tokens are HS256 with `role` = `teacher`, `sub`, `iss` = `lab-tracker`, `aud` = `lab-tracker-api` (the claims `teacher_id`, `login_id`, `name` are kept). A token with another role on a teacher route gives `403 FORBIDDEN_ROLE`; a token without a role (issued before Phase 4) gives `401 INVALID_TOKEN`. `429 RATE_LIMITED` responses carry `Retry-After`. `GET /api/health` returns `503 {status:"error", error, code:"DB_UNAVAILABLE", correlation_id}` on database failure.

Status legend: **K** kept contract (fields may be added, never removed; NFR-COMP-01) · **N** new · **L** legacy (disabled by default, C4).

## 7.1 Teacher API

| St | Method & path | Auth | Request | Success response | Errors | Class.operation | FR |
|---|---|---|---|---|---|---|---|
| K | `POST /api/login` | — (rate-limited) | `{login_id, password}` | 200 `{token, teacher:{login_id, name}}` | 400 `VALIDATION`, 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED` | AuthService.loginTeacher | FR-TA-01/02/06 |
| K | `GET /api/me` | teacher | — | 200 `{teacher:{teacher_id, login_id, name}}` | 401 | AuthMiddleware.requireRole | FR-TA-05 |
| K | `GET /api/health` | — | — | 200 `{status:"ok", db_time}` | 503 `{status:"error", code:"DB_UNAVAILABLE"}` | — | FR-AD-04 |
| K | `POST /api/start-lab` | teacher | `{duration, scheduled_start?}` (minutes, ISO-8601) | 200 `{message, session, status:"active"|"scheduled"}` | 400 `INVALID_DURATION`/`START_IN_PAST`, 409 `OVERLAP` | LabSessionService.startNow / schedule | FR-LM-01..03/08 |
| K | `POST /api/end-lab` | teacher | `{lab_session_id?}` (default: current or next) | 200 `{message, session}` | 404 `NO_SESSION`, 409 `INVALID_STATE` | LabSessionService.endEarly / cancel | FR-LM-06/07 |
| K | `GET /api/current-lab` | — | — | 200 `LabSession \| null` (times only) | — | LabSessionService.getCurrent | FR-LM-10 |
| K | `GET /api/next-lab` | teacher | — | 200 `LabSession \| null` | — | LabSessionService.getNext | FR-LM-05 |
| K | `GET /api/active-sessions` | teacher | — | 200 `[{usn, name, session_id, participation_id, login_time, connection_state, terminal?, files?}]`; `terminal`/`files` only for legacy flat-file sessions | — | MonitoringQueryService.listActiveParticipants | FR-TM-01/02/09 |
| K | `GET /api/attendance` | teacher | `?lab_session_id=` (default latest ended) | 200 `[{usn, name, status, ...}]` (old fields kept) | — | AttendanceService.getAttendance | FR-AT-04 |
| N | `GET /api/participations/:id/events` | teacher | `?after=<cursor>&limit=≤200` | 200 `{events:[TimelineEntry], next_cursor}` | 404 | MonitoringQueryService.getTimeline | FR-TM-03..06, NFR-PERF-05 |
| N | `GET /api/labs/:id/attendance` | teacher | — | 200 `{final:bool, policy_id, records:[{usn, name, status, connected_seconds, first_joined_at, last_seen_at, connection_count}]}` | 404 | AttendanceService.computeProvisional / getAttendance | FR-AT-01..06 |
| N | `GET /api/labs` | teacher | `?page&size` | 200 `[{lab_session_id, start_time, end_time, state, created_by, counts}]` | — | HistoryService.listPastSessions | FR-HI-01 |
| N | `GET /api/labs/:id` | teacher | — | 200 `{session, attendance, participants:[...]}` | 404 | HistoryService.getSessionDetail | FR-HI-02 |
| N | `GET /api/students` | teacher | `?q=` | 200 `[{usn, name, login_id}]` | — | HistoryService.searchStudents | FR-HI-03 |
| N | `GET /api/students/:usn/history` | teacher | — | 200 `[{lab_session_id, start_time, status, participation_id}]` | 404 | HistoryService.getStudentHistory | FR-HI-04 |
| N (Phase 6) | `GET /api/active-participants` | teacher | — | 200 `[{usn, name, session_id, participation_id, lab_session_id, login_time, last_seen_at, connection_state: "ACTIVE"\|"STALE", client_platform, client_host, agent_version}]`, one row per student with an open agent connection | 401, 403 | MonitoringQueryService.listActiveParticipants | FR-TM-01/02 |
| N (Phase 6) | `GET /api/students/:usn/connections` | teacher | `usn` ≤ 32 chars | 200 `[{connection_id, participation_id, lab_session_id, login_time, logout_time, last_seen_at, close_reason, client_*}]` newest first | 400, 401, 403 | MonitoringQueryService.getStudentConnectionHistory | FR-PC-13, FR-HI-04 (connections part) |
| N (Phase 6) | `GET /api/participations/:id/connections` | teacher | `id` positive integer | 200 same fields, oldest first | 400, 401, 403 | MonitoringQueryService.getParticipationConnections | FR-PC-03/13 |

*Phase 6 note:* `GET /api/active-sessions` keeps its legacy shape (frozen by the approved golden master); the agent view with `connection_state` is `GET /api/active-participants` until both are merged (TD-52). `GET /api/students/:usn/history` is not implemented yet (attendance/history phase).

## 7.2 Agent API (student role)

| Method & path | Request | Success | Errors | Class.operation | FR |
|---|---|---|---|---|---|
| `POST /api/agent/login` | `{login_id, password, client:{platform, hostname, shell, agent_version}}` | 200 `{token, expires_at, participation_id, connection_id, resumed, lab:{lab_session_id, start_time, end_time}, server_time}` | 401 `INVALID_CREDENTIALS`, 403 `NO_ACTIVE_LAB` + `{next_lab}`, 429 | ParticipationService.joinLab | FR-SA-03..05, FR-PC-01..04 |
| `GET /api/agent/status` | — | 200 `{state:"active"|"ending"|"ended", lab_end_time, server_time}` | 401 `REVOKED` (connection closed/superseded), 401 `TOKEN_EXPIRED` | ParticipationService.heartbeat | FR-PC-05..11, FR-ED-07 |
| `POST /api/agent/events` | `{events:[EventEnvelope]}` (≤ 100 events, ≤ 512 KB) | 200 `{accepted:[id], duplicate:[id], rejected:[{event_id, reason}]}` | 400, 401 `REVOKED`, 413 `BATCH_TOO_LARGE`, 429 | EventIngestionService.ingest | FR-ED-01..11 |
| `POST /api/agent/logout` | `{reason:"student_exit"}` | 204 | 401 | ParticipationService.leave | FR-SA-09, FR-PC-13 |

*Phase 7 implementation of `POST /api/agent/events`:* student token with an open bound connection; ≤ `EVENT_BATCH_MAX_COUNT` (100) events and ≤ `EVENT_BATCH_MAX_BYTES` (512 KB), else `413 BATCH_TOO_LARGE`; `400` if `events` is not an array. Window: [participation first join − 60 s, lab end + 60 s] (`OUT_OF_WINDOW`). **File events carry metadata only** (`path`, `size`, `sha256` / `last_sha256`, `binary`, optional `hash_skipped`); a `content` field is rejected (`MALFORMED`). Ids already stored (either table) or repeated in the batch are `duplicate`. `agent_clock_raw` is accepted but not stored.

*Phase 6 implementation (login, status, logout):*
- Student token: HS256, `role: "student"`, `sub` = USN, `connection_id`, `participation_id`, `lab_session_id`, `exp` = lab end + `RECONNECT_GRACE_SECONDS`. Every agent request also checks that the bound connection is still open.
- `401 REVOKED` bodies carry `close_reason`: `superseded`, `heartbeat_timeout`, `lab_ended`, `student_exit` (or `null`).
- `GET /api/agent/status` closes a connection silent for longer than `RECONNECT_GRACE_SECONDS` (`heartbeat_timeout`) instead of reviving it; within the grace period the same connection resumes.
- `POST /api/agent/logout`: `reason` is optional and may only be `student_exit` (other values → `400 VALIDATION`); the stored reason is always `STUDENT_EXIT`.
- `client` on login: optional object; `platform`, `shell`, `agent_version` ≤ 64 chars, `hostname` ≤ 255 chars (else `400`).
- Agent logins are rate-limited like teacher logins (D6) but with a separate limiter.
- A server-side expiry run (every `EXPIRY_INTERVAL_SECONDS`, default 30) closes silent connections and the connections/participations of ended labs (`lab_ended`).

**EventEnvelope**: `{event_id: uuid, type: "command.executed"|"file.baseline"|"file.created"|"file.modified"|"file.deleted"|"agent.started"|"agent.stopped"|"monitor.gap", seq: int, occurred_at: ISO, agent_clock_raw: ISO, data: {...}}`. The `data` fields per type are defined in `docs/audit/monitoring-agent-design.md` §3.
**Rejection reasons:** `OUT_OF_WINDOW`, `MALFORMED`, `UNKNOWN_TYPE`, `PATH_OUTSIDE_WORKSPACE`, `PAYLOAD_TOO_LARGE`.

## 7.3 Legacy API (L): disabled unless `LEGACY_STUDENT_API=true`

`POST /api/start-session`, `/api/end-session`, `/api/log-command`, `/api/log-file`. When enabled, they keep their old request shapes, validate `session_id` (positive integer, existing, open), and add `Deprecation: true` and `Sunset: <date>` headers. *Phase 4 implementation:* the flag is accepted only when `HOST` is a loopback address (D8), and requests from non-loopback addresses get the default 404; invalid `session_id` → `400 VALIDATION`, unknown → `404 SESSION_NOT_FOUND`, closed → `409 SESSION_CLOSED`; `Sunset: Wed, 30 Jun 2027 00:00:00 GMT` (placeholder until stage R3 is scheduled). When disabled, they return 404. They are removed in stages R3–R4 (FR-LG-01..03).

## 7.4 Not exposed

`/api/lab/start`, `/api/lab/stop`, `/api/time-adjustment` remain as they are until OD-07 is decided. They are not part of the documented API.
