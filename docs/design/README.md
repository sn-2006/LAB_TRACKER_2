# Phase 2: OOAD Analysis and Design Models

Status: complete, for review · 2026-11-18.
Authoritative faculty source: the case-study assignment *Applying OOA, OOD and Design Patterns: Lab Tracker* (OD-11 resolved, see `09-validation-report.md` §9.1).
Scope: documentation and diagrams only. Application code, database, dependencies, configuration and Git were not changed.

## Reading order (matches the faculty report structure: Tasks 1–5)

| File | Faculty task | Content |
|---|---|---|
| `01-object-basics.md` | Task 1 (Unit I) | Overview, objects → classes, 8 CRC cards, collaboration walkthrough, encapsulation/hiding, hierarchy, polymorphism, aggregation/composition |
| `02-uml-models.md` | Task 2 (Unit II) | Explanation and justification of every UML diagram |
| `03-oo-analysis.md` | Task 3 (Unit III) | Actors, 4 detailed use cases, noun-phrase table, use-case driven refinement, relationships, final classes |
| `04-oo-design.md` | Task 4 (Unit IV) | Axioms, all 6 corollaries, coupling/cohesion, before/after, visibility and protocols, operation notation, 5 pitfalls, SOLID |
| `05-patterns-architecture.md` | Task 5 (Unit V) | Factory Method, Adapter, Strategy (with before/after + code sketches); Layers + MVC architecture |
| `06-data-design.md` | (supporting) | As-is / to-be ER, class→table mapping, inheritance mapping, change groups (no fixed migration IDs) |
| `07-api-specification.md` | (supporting) | Kept, new and legacy endpoints with class.operation and FR links |
| `08-design-traceability.md` | (supporting) | SRS component → class, operation → requirement, diagram → use case |
| `09-validation-report.md` | (QA) | Faculty checklist, consistency checks, known limitations |
| `10-pattern-map.md` | (as built, Phase 8) | Where each pattern is implemented and tested; as-built class diagrams `cls-backend-phase8-as-built.puml`, `cls-agent-as-built.puml` |
| `diagrams/*.puml` | — | 25 PlantUML files / 31 diagrams |

## Conventions
- **[E]** existing implementation (with file:line evidence) · **[P]** proposed design.
- The class `LabSession` = SRS "lab occurrence" = table `active_lab_sessions`. The class `Lab` = table `lab_sessions`. The class `Connection` = table `student_lab_sessions`.
- Rendering: open any `.puml` with a PlantUML tool. Export PNG/SVG for the PDF report.

## Key design decisions (one line each; justification in the referenced section)

| Decision | Where |
|---|---|
| `StudentLabSession` split into `Participation` + `Connection` (enables reconnect and grace period) | `04` §4.4b |
| LabSession and Connection states are derived from timestamps, not stored | `02` §2.5, `04` §4.1 |
| `User` and `MonitoringEvent` are the only inheritance hierarchies; variation via interfaces | `04` §4.2 (C6) |
| `LabHistory` is a query service, not an entity | `03` §3.3 |
| Factory Method for platform shells; Adapter for hook formats; Strategy for attendance | `05` |
| Layers + MVC; the domain layer has no framework imports | `05` §5.5 |
| Table-per-concrete-class for User; discriminator table for Command/Agent events | `06` §6.3 |

## Proposed next phase: Phase 3, Safety Net and Structure (first implementation phase)

Prerequisites: approval of the Git safe file list (OD-16). The test DB and test dependencies stay deferred (C6/OD-17) unless you approve them.

1. Initialise Git with the approved file list and `.gitignore` additions; first commit (only after approval).
2. Backup guide for the live database, and a schema-only comparison of the live DB with `schema.sql` (you run it; this resolves ASM-08 before change group [A]).
3. Refactor `backend/server.js` into the layers of `cls-backend-design.puml` **without behaviour change**. Endpoint contracts are unchanged; domain classes (`LabSession`, `Connection`, `Participation`, policies) are added as pure modules.
4. Dependency-free unit tests with `node:test` for the pure domain classes: `LabSession.getState`, `Connection.getState`, `ThresholdAttendancePolicy`, `PresentAtEndPolicy`, `formatDuration`. No database or new packages needed.
5. Move obsolete files to `archive/` (never delete), per roadmap CH-1.5.

The implementation follows these diagrams class-for-class, so the final report's code snippets will match the models.
