# Task 5: Design Patterns and Architecture (Unit V)

Three patterns, one per GoF category, each chosen because a real Lab Tracker problem needs it. The code snippets are **design-level sketches** (plain JavaScript, Node.js 20). The real implementation follows in Phases 7–9, and the final report must quote the implemented code, since the faculty penalises "diagrams that do not match the code".

## 5.1 Creational: Factory Method (parameterised), `ShellAdapterFactory`

- **Problem in the project:** the student client must open a monitored shell on Linux (Bash), Windows (PowerShell), Git Bash and WSL (SRS CP-01..04). Today `start_lab.sh` hard-wires Bash: it generates a Bash rcfile inline and runs `bash --rcfile` (`start_lab.sh:86-116`). That's why the system cannot run on Windows PowerShell. Platform detection must not leak into `MonitoringAgent`.
- **Why Factory Method:** the agent needs *one* product (a `ShellAdapter`) whose concrete class depends on runtime facts (OS, available shells, user preference). GoF's *parameterised factory method* variant fits exactly: `createFor(platform, preference)` returns the right concrete adapter, and the agent depends only on the `ShellAdapter` interface.
- **Alternatives rejected:**
  - **Abstract Factory:** there is no family of related products that varies together. Process termination varies by OS (Windows vs POSIX), but shell choice varies independently (Git Bash runs on Windows), so a family hierarchy would be artificial.
  - **Singleton:** doesn't address variation.
  - **`if/else` in `MonitoringAgent`:** violates open/closed and mixes lifecycle with platform logic.
- **Before/after:** `diagrams/pat-factory-method.puml` (`pat-factory-method-before`, `pat-factory-method-after`).

```js
// agent/src/shell/shell-adapter-factory.js  [design sketch]
class ShellAdapterFactory {
  createFor(platform, preference = null) {
    const wanted = preference ?? (platform.os === 'win32' && !platform.isGitBash ? 'powershell' : 'bash');
    if (wanted === 'powershell') return new PowerShellAdapter({ executable: platform.powershellPath });
    if (wanted === 'bash' && platform.bashPath) return new BashShellAdapter({ bashPath: platform.bashPath });
    throw new UnsupportedPlatformError(platform);   // CP-09: cmd.exe / no shell found
  }
}
// MonitoringAgent: const adapter = factory.createFor(detectPlatform(), config.shellPreference);
```

## 5.2 Structural: Adapter, `ShellAdapter` with Bash and PowerShell adapters

- **Problem in the project:** each shell can only report commands in its own native way. Bash's `PROMPT_COMMAND` + `history 1` writes a tab-separated, base64-encoded line. PowerShell's `prompt` + `Get-History` writes JSON with a real start time and `$?`/`$LASTEXITCODE`. The existing design avoided this by making the Bash hook speak HTTP itself, which caused the quoting bug, the `python3`/`curl` dependency and silent loss (`sessions/6_commands.log`, audit TD-11).
- **Why Adapter:** the hook scripts (adaptees) keep the formats that are natural and safe for their shell. Each adapter converts its adaptee's records into the one target interface, `parseRecord(line) → CommandRecord`, that `CommandMonitor` (the client) understands. Adding a shell never changes `CommandMonitor`, redaction or delivery.
- **Alternatives rejected:**
  - **One universal record format written by both hooks:** that would force JSON escaping into Bash without Python, which is exactly the original bug's source.
  - **Facade:** it simplifies a subsystem but does not reconcile incompatible interfaces.
  - **Decorator:** it adds behaviour; it doesn't translate.
- **Before/after:** `diagrams/pat-adapter.puml`.

```js
// agent/src/shell/bash-shell-adapter.js  [design sketch]
class BashShellAdapter {
  getShellType() { return 'bash'; }
  parseRecord(line) {                         // "ms\texit\thistId\tb64(cwd)\tb64(cmd)"
    const p = line.split('\t');
    if (p.length !== 5) return null;          // LSP: unknown lines -> null, never throw
    const b64 = s => Buffer.from(s, 'base64').toString('utf8');
    return { occurredAt: new Date(Number(p[0])), exitCode: Number(p[1]), historyId: Number(p[2]),
             cwd: b64(p[3]), text: b64(p[4]), shell: 'bash' };
  }
}
class PowerShellAdapter {
  getShellType() { return 'powershell'; }
  parseRecord(line) {
    let r; try { r = JSON.parse(line); } catch { return null; }
    return { occurredAt: new Date(r.t), exitCode: r.ec ?? (r.ok ? 0 : 1), historyId: r.id,
             cwd: r.cwd, text: r.cmd, shell: 'powershell' };
  }
}
```

**How 5.1 and 5.2 work together:** the factory solves *which* object to create; the adapter solves *how* incompatible shell outputs present one interface. They are separate problems, so this is not one pattern counted twice.

## 5.3 Behavioural: Strategy, `AttendancePolicy`

- **Problem in the project:** today the attendance rule lives in SQL inside a route handler (`server.js:308-323`): "present if connected at the end of the latest session". The approved requirements need present/late/partial/absent with **configurable** thresholds whose values are **not yet confirmed** (OD-01, OD-03). Rules may differ between labs, and frozen records must say which rule produced them.
- **Why Strategy:** classification is a family of interchangeable algorithms with one signature. `AttendanceService` (context) gathers the facts once (connection intervals, first join, connected at end) and delegates the decision to the injected policy. `ThresholdAttendancePolicy` implements the new rule. `PresentAtEndPolicy` reproduces the *existing* behaviour, so results can be compared during migration. `policyId` is stored in each `AttendanceRecord` (traceability, FR-AT-05).
- **Alternatives rejected:**
  - **Template Method:** the computation skeleton never varies; only the decision does.
  - **Configuration flags inside `AttendanceService`:** they grow into conditionals and can't express a different rule family.
  - **Observer:** solves notification, not variation of an algorithm.
- **Before/after:** `diagrams/pat-strategy.puml`.

```js
// backend/src/domain/attendance/threshold-attendance-policy.js  [design sketch]
class ThresholdAttendancePolicy {
  #presentPercent; #lateMinutes;
  constructor({ presentPercent, lateMinutes }) { this.#presentPercent = presentPercent; this.#lateMinutes = lateMinutes; }
  getPolicyId() { return `threshold:v1:${this.#presentPercent}:${this.#lateMinutes}`; }
  classify({ hasParticipation, connectedSeconds, sessionWindow, firstJoinedAt }) {
    if (!hasParticipation) return 'ABSENT';
    const pct = 100 * connectedSeconds / sessionWindow.seconds();
    if (pct < this.#presentPercent) return 'PARTIAL';
    const lateAfter = sessionWindow.start.getTime() + this.#lateMinutes * 60_000;
    return firstJoinedAt.getTime() > lateAfter ? 'LATE' : 'PRESENT';
  }
}
class PresentAtEndPolicy {                       // existing rule, kept for comparison
  getPolicyId() { return 'present-at-end:v0'; }
  classify({ hasParticipation, connectedAtEnd }) { return hasParticipation && connectedAtEnd ? 'PRESENT' : 'ABSENT'; }
}
// composition root: new AttendanceService({ policy: new ThresholdAttendancePolicy(config.attendance), ... })
```

## 5.4 Supporting patterns already implied by the design (not counted toward the three)

| Pattern | Where | Why it is natural here, not forced |
|---|---|---|
| **Observer** | `SessionMonitor` emits `active` / `ending` / `ended` / `revoked` / `offline` (Node `EventEmitter`); `MonitoringAgent` subscribes | Several modules must react to one status change without polling each other |
| **Template Method** (light) | `MonitoringEvent.validate()` runs common window checks, then calls the subclass hook `validatePayload()` | Fixed validation skeleton with variable step |
| **Module singleton** | `Database` pool and `Config` (Node module cache), as in the existing `server.js` | One pool per process is a resource rule. It is not counted as the creational pattern because it solves no design problem |
| **Repository** (enterprise pattern) | Data-access layer | Hides SQL from services (information hiding) |

## 5.5 Architectural pattern: Layers (backend) + MVC (dashboard), client–server over LAN

Component diagram: `diagrams/cmp-layered-architecture.puml`. Deployment: `diagrams/dep-two-laptop-lan.puml`.

| Layer | Contents | May depend on |
|---|---|---|
| Presentation | Express routes, middleware (auth, validation, errors, rate limits) | Service |
| Service (application) | AuthService, TokenService, LabSessionService, ParticipationService, EventIngestionService, ExpiryService, AttendanceService, MonitoringQueryService, HistoryService | Domain, Repository, Config |
| Domain | Entities, value objects, policies (User…AttendancePolicy) | nothing (pure) |
| Data access | Repositories | Domain (to build objects), Database |
| Infrastructure | Database pool, Config, Clock | external libraries |

**Dependency rule:** arrows only point downward. Domain classes never import Express or `pg`, which is what makes them unit-testable without a database (relevant while the test DB is deferred, C6).

**Dashboard (MVC):** Views (React components) → Controllers (hooks: `useAuth`, `usePolling`, `useLabControls`) → Model (`api/client.js` + returned data). The existing visual design is kept (NFR-USE-04).

**Agent:** not layered in the same way. It is a small controller (`MonitoringAgent`) over pipeline modules (monitors → `EventFactory` → `EventQueue` → `DeliveryWorker` → `ApiClient`), which is a pipes-and-filters arrangement inside one process.

**Justification:**
- Layers suit a database-backed REST service and match the hint table for DBMS projects.
- MVC matches React's component/hook split.
- The client–server split over the LAN is the approved architecture (ADR-001).
