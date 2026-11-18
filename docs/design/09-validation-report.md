# Phase 2 Validation Report

Date: 2026-11-18.

## 9.1 Sources used (OD-11 resolution)

| Source | Use |
|---|---|
| `OOAD-Casestudy-10Marks.docx` (user's Downloads folder): "Applying Object-Oriented Analysis, Design and Design Patterns to design a Project", project title *Lab Tracker* | **Authoritative** list of Tasks 1–5, ground rules, hints, submission format. The document also contains the team's earlier Task 1/Task 2 draft, which this design reconciles with (`01-object-basics.md` §1.2) |
| Department OOAD report template (title page, certificate, evaluation sheet, table of contents), as seen in a sample report in the same folder | Report *structure* only. The sample belongs to another team and project; none of its content was used |
| SRS (`docs/requirements/`), audit and architecture (`docs/audit/`) | Requirements, constraints, existing-code evidence |

No separate file named "Report Guidelines" was found (OD-20).

## 9.2 Faculty requirement checklist

| # | Faculty requirement (case study §4 / user brief) | Where satisfied | Status |
|---|---|---|---|
| T1.1 | Half-page project overview: problem, users, features | `01-object-basics.md` §1.1 | ✅ |
| T1.2 | Main objects grouped into classes with state and behaviour | `01` §1.2 (+ reconciliation with team draft) | ✅ |
| T1.3 | CRC cards for ≥ 5 classes | `01` §1.3: 8 cards | ✅ |
| T1.4 | Collaboration to complete one use case | `01` §1.4 + `comm-join-collaboration.puml` | ✅ |
| T1.5 | Encapsulation and information hiding, class hierarchy, polymorphism, aggregation/containment, mapped to the real design | `01` §1.5 A–D (existing-code evidence + proposed classes) | ✅ |
| T2.1 | Use-case diagram: actors, ≥ 5 UCs, ≥ 1 include/extend | `uc-use-case.puml`: 4 actors, 21 UCs, 5 include, 3 extend | ✅ |
| T2.2 | Class diagram: ≥ 6 classes, multiplicity, role names, ≥ 1 aggregation/composition, ≥ 1 generalisation; special associations only where meaningful | `cls-domain.puml` (+ design diagrams); qualifier justified; association class / n-ary deliberately not used (`02` §2.2) | ✅ |
| T2.3 | Object diagram: realistic snapshot | `obj-active-lab-snapshot.puml` | ✅ |
| T2.4 | Two sequence/collaboration diagrams for different scenarios | 6 sequence diagrams (`seq-01`…`seq-06`) | ✅ |
| T2.5 | State chart for an object with a real life cycle | `stm-lab-session.puml` (+ connection, agent) | ✅ |
| T2.6 | Activity diagram of the main workflow | `act-main-workflow.puml` (+ attendance algorithm) | ✅ |
| T3.1 | Actors + ≥ 3 detailed use cases (actor, pre, main, alternate, post) | `03-oo-analysis.md` §3.1–3.2: 4 use cases | ✅ |
| T3.2 | Noun-phrase table classified relevant / irrelevant / fuzzy with reason | `03` §3.3: 36 noun phrases | ✅ |
| T3.3 | Use-case driven confirmation from sequence diagrams | `03` §3.4 | ✅ |
| T3.4 | Relationships (association, super-sub, a-part-of); final attributes and methods | `03` §3.5–3.6 | ✅ |
| T4.1 | ≥ 4 of 6 corollaries: table of corollary / found / changed | `04-oo-design.md` §4.2: all 6 | ✅ |
| T4.2 | Coupling and cohesion of ≥ 3 classes; before/after of ≥ 1 class | `04` §4.3 (5 classes), §4.4 (2 before/after) + `cls-before-after.puml` | ✅ |
| T4.3 | Visibility (public/private/protected) and public vs private protocol | `04` §4.5; visibility in all `cls-*` diagrams | ✅ |
| T4.4 | Refined attributes (types, defaults) and full UML operation notation | `04` §4.5; `cls-backend-design`, `cls-agent-design` | ✅ |
| T4.5 | ≥ 2 design pitfalls in the original code with fixes | `04` §4.6: 5 pitfalls with line references | ✅ |
| T4.+ | SOLID analysis (user brief) | `04` §4.7 | ✅ |
| T5.1 | 3 patterns, one per category: problem, why over alternatives, before/after class diagram, code snippet | `05-patterns-architecture.md` §5.1–5.3; `pat-*.puml` | ✅ design. ⚠ snippets are design sketches until implemented (OD-21) |
| T5.2 | Don't force patterns | Each pattern tied to an audited defect or a pending decision; supporting patterns listed separately and not counted (§5.4) | ✅ |
| T5.3 | Architectural pattern (Layers/MVC) with package or component diagram and dependency direction | `05` §5.5 + `cmp-layered-architecture.puml` | ✅ |
| U.7 | Component, deployment (two-laptop LAN) and ER diagrams | `cmp-layered-architecture`, `dep-two-laptop-lan`, `er-as-is`, `er-to-be` | ✅ |
| U.8 | API specification and class/operation traceability | `07-api-specification.md`, `08-design-traceability.md` | ✅ |
| U.9 | Don't lock migration IDs; trace to the existing schema and audit | `06-data-design.md` (change groups [A]–[J]; as-is ER from `schema.sql`) | ✅ |
| GR | Diagrams made with a UML tool (PlantUML accepted) | PlantUML sources | ✅ sources. ⚠ rendering not verified (§9.4) |
| GR | Every design decision justified | Justification column or paragraph in every section | ✅ |
| GR | Use own project; ≥ 6 classes, ≥ 3 use cases | Lab Tracker; 17 domain classes, 21 use cases | ✅ |
| SUB | Report PDF + refactored source with README showing where patterns are implemented; demo | Not part of Phase 2. Requires implementation (Phases 3–10) and report writing | ⏳ later phase |

## 9.3 Consistency checks performed

An automated cross-check script (kept outside the repository) was run over `docs/design/` and `docs/requirements/`. Final result: **0 problems**.

| Check | Result |
|---|---|
| Every `.puml` has matching `@startuml`/`@enduml` and balanced braces | pass (31 diagrams in 25 files) |
| Every sequence-diagram participant that is a class is declared in a class diagram | pass |
| Every synchronous message `X -> Y : op(...)` names an operation declared on Y's class (incl. inherited/realised) | pass. Initial run found an `emit()` call on the wrong object; it was corrected to the Observer callback `onSessionStatus()` |
| Use-case IDs in the diagram = SRS UC-01..21 | pass (21 = 21) |
| Every requirement ID cited in design docs/diagrams is defined in the SRS | pass (129 cited, all defined) |
| Every `.puml` referenced from a design document exists | pass |
| Every declared class/interface/enum is mentioned in a design document | pass (after adding TeacherRepository and AgentState to the traceability) |
| Enum values = state-chart states (LabSessionState, ConnectionState, AgentState); all CloseReason values used in `stm-connection` | pass |
| Manual: domain class names identical in class, object, sequence and state diagrams, the SRS glossary and the API | pass. "Lab occurrence" (SRS) = class `LabSession` = table `active_lab_sessions`, stated in the SRS glossary, `01` §1.2 and `06` §6.2 |

## 9.4 Known limitations of this validation

1. **Diagrams were not rendered.** Neither PlantUML nor Graphviz is installed, and downloading the PlantUML jar for validation was not permitted in this session. The checks above are structural and semantic, not a renderer. A small syntax risk remains, mainly in the qualifier note, nested states and swimlanes inside `fork`. Render all files once (VS Code PlantUML extension, `java -jar plantuml.jar docs/design/diagrams/*.puml`, or plantuml.com) and report any errors.
2. **Code snippets are design sketches.** The case study requires snippets of implemented code, and penalises diagrams that do not match the code. Implementation must follow these diagrams, or the diagrams must be updated, before the report is written (OD-21).
3. **Live database not inspected.** The as-is ER diagram reflects `db/schema.sql` (ASM-08).

## 9.5 Diagram inventory (25 files, 31 diagrams)

`uc-use-case`, `cls-domain`, `cls-backend-design`, `cls-agent-design`, `cls-before-after` (4 diagrams), `obj-active-lab-snapshot`, `comm-join-collaboration`, `seq-01-join-lab`, `seq-02-command-capture-delivery`, `seq-03-end-lab-attendance`, `seq-04-reconnect`, `seq-05-file-detection`, `seq-06-expiry`, `stm-lab-session`, `stm-connection`, `stm-agent-lifecycle`, `act-main-workflow`, `act-attendance-computation`, `cmp-layered-architecture`, `dep-two-laptop-lan`, `er-as-is`, `er-to-be`, `pat-factory-method` (2), `pat-adapter` (2), `pat-strategy` (2).
