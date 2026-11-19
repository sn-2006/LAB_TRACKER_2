# 9. Open Decisions

Each decision has an owner, the phase by which it must be resolved, and the default that applies until it is resolved. Nothing here blocks Phase 2 (modelling) unless marked **Blocking**.

| ID | Decision | Options | Default until resolved | Affects | Resolve by |
|---|---|---|---|---|---|
| OD-01 | Attendance thresholds | Presence percentage; late minutes | **75 % / 10 min, pending confirmation** (configurable) | FR-AT-02 | Before P9 |
| OD-02 | Timing and limit defaults (heartbeat 10 s, stale 30 s, grace 300 s, ending warning 120 s, scan 5 s, content 256 KB, …) | Accept / adjust | Values in `02-functional-requirements.md` §2.13 | FR-PC, FR-FM, FR-ED | Before P6 |
| OD-03 | Does time in `stale` state count toward connected time? | Count (benefit of doubt) / don't count | Don't count (`ATTENDANCE_COUNT_STALE=false`) | FR-AT-07 | Before P9 |
| OD-04 | Agent behaviour when no lab is active | Exit with message (existing) / wait and auto-join at start | Exit with message | FR-SA-05, agent state machine | Before P7 |
| OD-05 | Lab definition selection | Keep fixed default lab (`lab_id = 1`) / teacher selects from `lab_sessions` | Fixed default lab | FR-LM-09 | Before P6 |
| OD-06 | Attendance roster (who can be "absent") | All registered students / per-lab enrolment table | All registered students | FR-AT-03 | Before P9 |
| OD-07 | Dead features `time_adjustments`, `/api/time-adjustment`, `/api/lab/start`, `/api/lab/stop`, `lab_sessions.is_active` | Retain untouched / remove / implement (extension of individual time windows) | Retain untouched, unused | Scope | Before P9 |
| OD-08 | Target lab size for performance acceptance | e.g. 30 / 60 / 120 students | 60 | NFR-PERF, ASM-06 | Before P10 |
| OD-09 | Retention period for events and attendance | Indefinite / N days with purge tool | Indefinite | PRIV-09 | Before P10 |
| OD-10 | Wording of the student monitoring notice | Faculty / institution text | Draft in agent | FR-SA-06 | Before P7 |
| OD-11 | Faculty OOAD guideline document | — | **RESOLVED 2026-11-18.** Authoritative source: `OOAD-Casestudy-10Marks.docx` (case-study assignment: Tasks 1–5, ground rules, submission format §6). Report structure taken from the department report template, as seen in the front matter of a sample OOAD report in the same folder (format only; no content used). See `docs/design/09-validation-report.md` §9.1 | Phase 2 | Resolved |
| OD-20 | Is there a separate "Report Guidelines" file beyond the case-study §6 and the department template? | Provide file / confirm none | Use case-study §6 + department template | Final report | Before report writing |
| OD-21 | Report/README requirement: the final report must quote **implemented** code that matches the diagrams; pattern snippets in Phase 2 are design sketches | Accept | Design sketches now; replace with real code after implementation | Report | Before report writing |
| OD-12 | Student and teacher registration and password provisioning method | Admin CLI (proposed) / CSV import / dashboard screen | Admin CLI for passwords; registration via DB/seed | FR-AD-02/06 | Before P6 |
| OD-13 | Rate-limit values for logins | Per-login and per-IP thresholds | **RESOLVED (Phase 4, D6).** 5 failed attempts / 5 min per login ID (refused even with the correct password while locked); 100 attempts / 5 min per source IP. Configurable: `LOGIN_RATE_LIMIT_*` | SEC-08 | Resolved |
| OD-14 | Convert legacy `TIMESTAMP` columns to `TIMESTAMPTZ` (M009) | In core scope / optional Phase 11 | Optional; new columns use `TIMESTAMPTZ` | DB design | Before P5 |
| OD-15 | Historical flat-file logs in `sessions/` | Keep read-only display / one-off import into DB / archive only | Keep read-only display | FR-TM-09 | Before P9 |
| OD-16 | Safe Git file list and the seed password in `db/schema.sql` | Approve list; change or move seed | No Git (C7) | Phase 3 | **Blocking for Phase 3** |
| OD-17 | Test database `lab_tracker_test` and testing dependencies (`supertest`, `vitest`) | Approve / alternatives | **RESOLVED for the backend (Phase 4, D2).** `lab_tracker_test` and the temporary `lab_tracker_rehearsal_test` approved (names must end in `_test`; `npm run test:db`). `supertest` not needed (Node `fetch` + in-process server). `vitest` (frontend) still open | NFR-MAIN-03, all AT\* | Frontend part: before P9 |
| OD-18 | Should the agent capture the working directory when it is outside the workspace? | Full path / `<outside workspace>` marker | Marker only (privacy) | FR-CM-02, PRIV-02 | Before P8 |
| OD-19 | HTTPS on the LAN | Out of scope / optional Phase 11 | Out of core scope | CON-13 | Before P10 |
