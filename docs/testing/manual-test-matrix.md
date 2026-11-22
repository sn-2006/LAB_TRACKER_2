# Manual test matrix (two laptops, platforms, timing)

These tests need real hardware, a real network, an interactive console or a stopwatch. They are **not** covered by the automated suites and have **not been run yet**. Record each result (date, tester, pass/fail, notes) in the *Result* column.

Setup: `docs/operations/two-laptop-setup.md`. Use a rehearsal database whose name ends in `_test`, or the live database only after the approved rollout (runbook L1–L9).

Abbreviations: **T** teacher laptop, **S** student laptop, **D** dashboard.

## A. Two-laptop core flow

| # | Requirement | Procedure | Pass criterion | Result |
|---|---|---|---|---|
| A1 | FR-LM-01, NFR-USE-03 | D: *Now*, 60 min | Lab active, elapsed timer runs; ≤ 3 clicks/inputs | |
| A2 | FR-LM-02/03 (TD-19) | D: schedule for today +10 min **local time**, shortly before midnight if possible | Countdown correct; start shown at the local time chosen | |
| A3 | FR-LM-03 | D: try a second overlapping schedule; try 481 min | Red error message *overlaps* / *at most 480* shown; nothing created | |
| A4 | FR-SA-01..06, NFR-USE-01/05 | S: `scripts/start_lab.sh --backend http://<T-ip>:3001` (and `start_lab.cmd` on Windows) | One command + login ID + password; monitoring notice before the first prompt; terminal in `lab_users/<id>` | |
| A5 | FR-TM-01/02 | D: card appears within 5 s; badge *Active* | | |
| A6 | FR-TM-03, NFR-PERF-01 | S: run 40 commands; time each until visible in the open timeline (stopwatch or screen recording) | p95 ≤ 10 s; command text, folder and non-zero exit codes are correct | |
| A7 | FR-TM-04, NFR-PERF-02 | S: create, edit, delete 40 files (two with the same name in different folders) | p95 ≤ 15 s; files grouped by full path; no contents shown | |
| A8 | FR-ED-08 (redaction) | S: `curl -u user:secret http://x`, `export PASSWORD=abc`, `mysql -psecret` | Shown masked (`***`) with *redacted* marker | |
| A9 | FR-PC-06/07, NFR-REL-04 | S: Wi-Fi off 60 s, then on | D shows *Connection lost* within ~30 s, *Active* again after reconnect; same card; no attendance change | |
| A10 | NFR-REL-01 | S: Wi-Fi off 30 min while generating 500 commands/files; reconnect | All events appear within 2 min of reconnection (count in timeline / DB) | |
| A11 | FR-PC-08 | S: Wi-Fi off > 5 min, then start the agent again | Agent exits on the next heartbeat (or continues offline); relaunch joins the **same** lab participation | |
| A12 | NFR-REL-03 | S: kill the agent (`kill -9` / Task Manager) during the lab; relaunch | Queued events delivered; no spurious *created* for unchanged files | |
| A13 | NFR-REL-05 | T: stop and restart the backend during the lab | Agent keeps the shell; delivery resumes ≤ 70 s without student action | |
| A14 | NFR-REL-06 | T: stop PostgreSQL 20 s, start it again | Backend process stays up; D shows an error, then recovers ≤ 30 s | |
| A15 | FR-PC-11, FR-LM-06 | D: *Stop Session* (confirm) | Agent warns, then closes the shell; D attendance becomes **Final** | |
| A16 | FR-LM-04/PC-10 | Let a short (5 min) lab end by itself | Warning 2 min before; shell closed at the end; attendance final within 30 s | |
| A17 | FR-LM-07 | D: schedule a lab, then *Cancel Schedule* | Agent on S cannot join it (exit 3, "no active lab") | |
| A18 | FR-AT-01..06 | Students join on time, 15 min late, and leave halfway | present / late / partial / absent as expected; minutes plausible | |
| A19 | FR-HI-01..04 | D: History tab | Past labs with counts; lab detail; *Activity* opens the recorded timeline; student search by USN/name | |
| A20 | FR-PC-03 (supersede) | Log the same student in on a second laptop | First agent exits with code 5 (revoked) and a clear message | |

## B. Platforms

| # | Requirement | Procedure | Pass criterion | Result |
|---|---|---|---|---|
| B1 | CP (Linux) | A4–A9 on Ubuntu (native Bash) | as above | |
| B2 | CP (WSL) | A4–A9 in WSL 2 with the backend on the Windows host | as above (use the Windows LAN IP; see the WSL networking notes in `docs/operations/limitations.md`) | |
| B3 | CP (macOS) | A4–A9 if a Mac is available | as above | |
| B4 | CP (Windows PowerShell, interactive) | `start_lab.cmd` by double-click; type commands interactively, including a multi-line command, Ctrl+C and `exit` | Commands recorded with start time; window closes at lab end | |
| B5 | CP (Git Bash on Windows) | `scripts/start_lab.sh` from Git Bash | as A4–A7 | |
| B6 | NFR-USE-02 | Launchers without Node.js, with Node 18, with a wrong backend URL, a wrong password, no active lab, and the workspace set to the home folder | Each prints the cause and a corrective action | |

## C. Overhead and look

| # | Requirement | Procedure | Pass criterion | Result |
|---|---|---|---|---|
| C1 | NFR-PERF-06 | Workspace with 1 000 files / 50 MB; observe the agent process for 10 min (Task Manager / `top`) | average CPU ≤ 5 % of one core; memory ≤ 150 MB | |
| C2 | NFR-PERF-07 | 100 commands with and without the agent (`time` an empty command; prompt return) | median added latency ≤ 50 ms Bash, ≤ 100 ms PowerShell | |
| C3 | NFR-USE-04 | Screenshots of login and dashboard vs. the pre-Phase 8 UI (`git show phase7-complete:frontend/src/App.jsx`) | Same layout and theme; only added elements differ | |

## D. Release preconditions (owner)

| # | Item | Result |
|---|---|---|
| D1 | Live rollout L1–L9 executed after separate approval (`docs/operations/migration-runbook.md`) | |
| D2 | PlantUML diagrams rendered (VS Code PlantUML extension or `plantuml.jar`) and checked | |
| D3 | Decision on retiring the legacy endpoints (D8-9) after A1–A20 passed | |
