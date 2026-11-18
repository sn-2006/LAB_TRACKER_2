# 5. Constraints and Assumptions

## 5.1 Constraints (fixed; not open for redesign)

| ID | Constraint | Source |
|---|---|---|
| CON-01 | Two-laptop LAN deployment: the teacher laptop hosts backend, database and dashboard; student laptops run the agent and reach the backend by LAN IP on the same Wi-Fi network | Approved architecture |
| CON-02 | Retain the existing stack: Node.js + Express 4 backend, PostgreSQL database `lab_tracker`, React 18 + Vite 5 dashboard | Approved architecture; NFR-COMP-03 |
| CON-03 | Extend, don't rewrite. Existing files are refactored incrementally; existing data is preserved; useful existing endpoints keep their contracts | Approved architecture |
| CON-04 | Agent in plain JavaScript; **Node.js ≥ 20 is a documented prerequisite on student machines** | COR C5 |
| CON-05 | Communication over HTTP only (REST + polling). No additional protocols in the core scope | ADR D6 |
| CON-06 | No Telnet, no `welcome.py`, no student dashboard, no manual exercise logging, no workstation fault reporting | Approved architecture |
| CON-07 | The agent runs under the student's own account and **is not tamper-proof** | ADR §5 |
| CON-08 | **Command capture is limited to shell-hook capture** in the agent-launched shell (see `docs/audit/monitoring-agent-design.md` §5.4). Complete command capture must not be claimed | COR C2 |
| CON-09 | File monitoring covers only the workspace, at scan granularity. **Complete filesystem auditing must not be claimed** | ADR §5 |
| CON-10 | Legacy student endpoints are disabled by default during migration and are removed by plan | COR C4 |
| CON-11 | Process constraints for the current phases: no test database or testing dependencies until approved (C6); no Git initialisation or commits until the safe file list is approved (C7) | COR C6, C7 |
| CON-12 | Secrets (`.env` values, passwords, tokens) are never displayed, logged or committed | Phase 0 rules |
| CON-13 | Plain HTTP on the LAN in the core scope (credentials are exposed to network sniffing on the same Wi-Fi). HTTPS is optional hardening | ADR §5 |
| CON-14 | Single deployment, single active occurrence at a time (overlaps rejected, FR-LM-03). Multi-teacher deployment is excluded | README future work; X-7 |

## 5.2 Assumptions (to be validated; a violated assumption becomes a risk)

| ID | Assumption | If false |
|---|---|---|
| ASM-01 | Every student is pre-registered in `students` with a unique `login_id`, and has a password provisioned before the lab | Student cannot join; administrator provisions (UC-20) |
| ASM-02 | The Wi-Fi network allows client-to-client traffic (no AP/client isolation) and the teacher laptop's firewall allows inbound TCP on the backend port | Agents cannot connect; fallback is a phone hotspot (roadmap risk register) |
| ASM-03 | Laptop clocks differ by less than 5 minutes; the clock offset is corrected using server time | Event window checks may reject events; offset handling mitigates |
| ASM-04 | Students do their lab work in the agent-launched shell and inside the workspace | Activity elsewhere is not recorded (CON-07..09) |
| ASM-05 | Typical workspace ≤ 1 000 files and ≤ 50 MB | Scan cost rises; limits trigger `monitor.gap` |
| ASM-06 | Lab size up to **60 concurrent students** (provisional, OD-08) | Performance targets need re-evaluation |
| ASM-07 | Student laptops run Windows 10/11 or a mainstream Linux distribution with Bash ≥ 4 and GNU coreutils; Windows has Windows PowerShell 5.1 or PowerShell 7 | Unsupported platform message (CP-09) |
| ASM-08 | The live database matches `db/schema.sql` closely enough for a baseline migration; this will be confirmed by a schema-only dump before migrations | Baseline is adjusted to the live schema |
| ASM-09 | The teacher keeps the backend running for the whole lab | Agents queue events and retry (NFR-REL-05) |
| ASM-10 | All registered students form the attendance roster until enrolment is decided (OD-06) | Absent lists may include students from other classes |
| ASM-11 | No faculty OOAD guideline document is available in the workspace. The SRS follows the brief's OOAD expectations (actors, use cases, requirements traceable to UML models) | Structure is adjusted when the guideline is supplied (OD-11) |
