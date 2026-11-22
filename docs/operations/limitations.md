# Known limitations (release `phase8-complete`)

Accepted limits of the system as delivered. Each has a reason and, where relevant, a mitigation or the item that would remove it. Open technical debt is tracked in `docs/audit/technical-debt.md`.

## Monitoring scope

| Limitation | Reason / mitigation |
|---|---|
| **Not tamper-proof.** A student can stop the agent, edit its local files, work in another window or on another computer | The agent runs with the student's own rights (CON-02). Stopped agents and lost connections are visible to the teacher (*Connection lost*, gaps, attendance) |
| Only commands typed at the prompt of the agent-opened shell are recorded: not scripts' inner commands, aliases, functions, sub-shells, interactive programs (`python`, `mysql`, `ssh`), nested shells, other terminals or IDE terminals | Prompt-hook design (`agent/README.md` "Limitations"). Full list in the agent README |
| Bash records the time the prompt returns (end of the command); PowerShell records the start time | Hook mechanics of each shell |
| Several commands on one line (`a; b && c`) are one record | The line is recorded as typed |
| Redaction of secrets in command lines is best-effort pattern matching | Unknown secret formats can pass. The agent's own password is never recorded. Prompted passwords (`sudo`, `ssh`) are never seen |
| File monitoring sees only the state at each scan (every 5 s, plus notifications where available): several saves in between appear as one change | Polling design; avoids depending on platform watchers |
| File contents are never sent; files > 5 MB have no fingerprint; above 10 000 files a monitoring gap is recorded | Privacy decision (Phase 7) and resource limits (`agent/README.md` "Fixed parameters") |
| WSL: Windows-side edits under `/mnt/<drive>` are detected only by the periodic scan | No inotify events across the WSL drive mount. The agent prints a warning (CP-10) |
| WSL 2 networking: the backend URL is the **Windows host's LAN IP**, not `localhost`, when the backend runs on another laptop; with the backend on the same Windows machine, use the host IP from `ip route` (default gateway) or WSL mirrored networking | WSL 2 uses a NAT'ed virtual network by default |

## Attendance

| Limitation | Reason / mitigation |
|---|---|
| Connected time has heartbeat granularity (10 s): an open connection counts until its last heartbeat | FR-AT-01. Stale time counts only with `ATTENDANCE_COUNT_STALE=true` |
| Thresholds (75 % present, 10 min late) are defaults pending confirmation (OD-01) | Configurable in `backend/.env`. Changes affect only labs finalised afterwards (frozen records, FR-AT-05) |
| Roster = all active registered students (OD-06 default) | There is no course/section model yet (OD-05). Students outside the class appear as *absent* |
| Labs created before Phase 8 (no `created_by`) keep the old "present at the end" list without statuses | Their participation data does not exist |

## Security and operation

| Limitation | Reason / mitigation |
|---|---|
| Plain HTTP on the LAN; tokens and passwords cross the network unencrypted | CON-13 (LAN-only classroom use); HTTPS is out of scope (D8-10). Use a private network, not public Wi-Fi |
| Teacher token is kept in the browser's `localStorage` (TD-08) and cannot be revoked server-side before it expires (12 h) | Stateless JWT. Log out on shared computers; rotate `JWT_SECRET` to invalidate all tokens |
| Login rate limits are in memory: reset on restart, not shared between processes | Single-process deployment (TD-50) |
| `GET /api/current-lab` is public (returns lab times only) | Needed by the agent before login |
| Legacy student endpoints (`/api/start-session`, …) remain in the code, disabled by default and refused on non-loopback hosts | Retirement after the two-laptop validation (D8-9). `scripts/legacy/start_lab_legacy.sh` needs `LEGACY_STUDENT_API=true` |
| Dead endpoints `/api/lab/start`, `/api/lab/stop`, `/api/time-adjustment` remain (OD-07) | Out of scope (D8-10); not part of the documented API |
| Database columns are `TIMESTAMP` (without time zone); the code casts to `TIMESTAMPTZ`. The database server's time zone must not change while data exist | Converting the columns is out of scope (D8-10) |
| One backend process, one PostgreSQL database, one teacher laptop | Classroom scale. The load test shows headroom at 60 agents (`docs/testing/load-test-results.json`) |

## Testing

| Limitation | Reason / mitigation |
|---|---|
| The load test ran on one laptop: load generator, backend and PostgreSQL share CPU, and there is no Wi-Fi latency | Results are an upper bound for server-side latency. The real network is covered by manual tests A6/A7 |
| Linux, WSL, macOS, an interactive PowerShell console and two-laptop behaviour are verified only manually | `docs/testing/manual-test-matrix.md` (TD-57) |
| PlantUML diagrams are source files; they were not rendered in this environment | Render with the VS Code PlantUML extension or `plantuml.jar` (manual step D2) |
