# Software Requirements Specification: LAB_TRACKER2

Phase 1 (Requirements Reconciliation and SRS) · version 1.0 · 2026-11-18 · status: **for review**

## Basis
- Phase 0 audit: `docs/audit/project-inventory.md` … `implementation-status.md`
- Approved architecture with corrections C1–C7: `docs/audit/final-architecture-decision.md`, `existing-vs-proposed-architecture.md`, `monitoring-agent-design.md`, `revised-implementation-roadmap.md`
- Original functionality: `backend/server.js`, `frontend/src/App.jsx`, `scripts/*.sh`, `db/schema.sql`, `README.md`
- Faculty OOAD guidelines: **no document was found in the workspace** (OD-11). The structure follows the OOAD expectations stated in the project brief.

## Contents

| File | Content |
|---|---|
| `01-introduction.md` | Conventions, problem statement, objectives, scope and exclusions, stakeholders, actors, glossary |
| `02-functional-requirements.md` | 96 functional requirements (FR-TA, LM, SA, PC, CM, FM, ED, TM, AT, HI, AD, LG) and configurable parameters |
| `03-non-functional-requirements.md` | Performance, reliability, usability, maintainability and compatibility requirements with measurable acceptance criteria |
| `04-use-cases.md` | 21 use cases, include/extend relationships, actor responsibilities, fully dressed core flows |
| `05-constraints-assumptions.md` | 14 constraints, 11 assumptions |
| `06-security-privacy.md` | SEC-01..15, PRIV-01..10, accepted threats |
| `07-cross-platform.md` | Platform matrix, CP-01..12, two-laptop demo requirements, platform limitations |
| `08-traceability-matrix.md` | Requirement → source → use case → component → evidence → phase → verification; backward trace from audit defects |
| `09-open-decisions.md` | OD-01..19 with defaults and deadlines |

## Requirement counts

| Group | Total | Existing working [E] | Existing defective/partial [E\*] | New [N] |
|---|---|---|---|---|
| Functional | 96 | 9 | 28 | 59 |
| Non-functional (PERF/REL/USE/MAIN/COMP) | 31 | — | — | — |
| Security / privacy | 25 | — | — | — |
| Cross-platform + demo | 16 | — | — | — |

## Proposed Phase 2: OOAD Analysis and Design Models (documentation only)

Output folder: `docs/design/`. No code, DB, dependency, configuration or Git changes.

| # | Deliverable | Derived from |
|---|---|---|
| 2.1 | Use-case diagram(s): Teacher, Student, Administrator, System Clock; include/extend | `04-use-cases.md` §4.1–4.2 |
| 2.2 | Domain (analysis) class diagram: Teacher, Student, LabDefinition, LabOccurrence, Participation, Connection, CommandEvent, FileEvent, AttendanceRecord, with multiplicities | Glossary, FR-PC/ED/AT |
| 2.3 | Design class diagrams: backend (routes → services → repositories), agent modules, with responsibilities, key operations and GRASP/SOLID rationale | Traceability components §8.1 |
| 2.4 | Sequence diagrams: Join Lab, Command capture & delivery, File change detection, Reconnect within / after grace, End Lab Early, Expiry reaper | UC-12/13/14/15/16/06/18 |
| 2.5 | State machine diagrams: LabOccurrence (scheduled/active/ended/cancelled), Connection (active/stale/closed), Agent lifecycle | FR-LM, FR-PC, agent design §2 |
| 2.6 | Activity diagrams: Attendance computation, Event ingestion validation | FR-AT, FR-ED |
| 2.7 | Component and deployment diagrams (two-laptop LAN) | ADR §2, CON-01 |
| 2.8 | Logical ER diagram + migration-level schema design (M000–M008), incl. constraints and indexes | `existing-vs-proposed-architecture.md` §5 |
| 2.9 | API specification (request/response schemas, error codes) for kept, new and legacy endpoints | FR-ED, FR-PC, SEC |
| 2.10 | Design-to-requirement trace update (add class/operation IDs to the matrix) | `08-traceability-matrix.md` |

**Notation:** PlantUML or Mermaid sources in the repository (text, diff-friendly), plus rendered images if the faculty requires them (OD-11).
**Gate:** you review the models, and resolve OD-11 for sign-off, before implementation Phase 3 begins.
