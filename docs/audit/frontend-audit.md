# Frontend Audit

**Stack:** React 18.3.1 + Vite 5.4.21, plain JSX (no TypeScript), `lucide-react` icons. No router, no state library, no HTTP client wrapper, no lint/test tooling.
**Build:** verified — `vite build` succeeds; output identical to committed `frontend/dist/`.

## Structure

| File | Role |
|---|---|
| `frontend/src/main.jsx` | Mounts `<App/>` in `StrictMode` |
| `frontend/src/App.jsx` | **Single 604-line component** containing login page, dashboard, polling, timers, log parser and modal |
| `frontend/src/index.css` | Global theme (pastel palette) |
| `frontend/fix.py` | Obsolete patch script targeting `/Users/<user>/...` and a `MOCK_FILES` constant that no longer exists — dead |

There are no components folder, pages, hooks, services or context.

## Routing

None. `App` conditionally renders the login form when `token` is null (`App.jsx:293-330`), otherwise the dashboard. No URLs per view, so no deep links or history pages.

## Authentication flow

1. `handleLogin` (`App.jsx:40-64`) → `POST /api/login` → stores `teacher_token` and `teacher_info` in **localStorage**.
2. Every authenticated fetch adds `Authorization: Bearer`. A `401` calls `handleLogout`.
3. Token is never validated on load (`/api/me` unused). An expired token shows the dashboard shell until the first poll returns 401.
4. `JSON.parse(localStorage.getItem('teacher_info'))` (`App.jsx:13`) throws on corrupted storage → blank app.

## API integration

| Call | Interval | Auth header | Notes |
|---|---|---|---|
| `/api/active-sessions` | 5 s | yes | Returns full log text each poll |
| `/api/current-lab` | 5 s | **no** | Endpoint is public |
| `/api/next-lab` | 5 s | yes | |
| `/api/attendance` | on change | yes | Effect depends on the `currentLab` object, which is replaced on every poll, so this refetches about every 5 s while idle |
| `/api/start-lab`, `/api/end-lab` | on click | yes | Errors swallowed (`catch (err) {}`), so the user gets no feedback |

Three independent `setInterval` pollers (no WebSocket/SSE). `BACKEND_URL` is read from `VITE_BACKEND_URL`.

## Dashboard feature status

| Feature | Status | Evidence |
|---|---|---|
| Teacher login / logout | **VERIFIED** (build) / UNVERIFIED (runtime) | `App.jsx:40-71` |
| Start lab now | PARTIAL | `handleStartLab(true)` `App.jsx:188-215`; no error feedback |
| Schedule lab (date/time/duration) | PARTIAL / DEFECTIVE | Default date uses `toISOString()` (UTC) while default time is local (`App.jsx:31-36`). In IST between 00:00 and 05:30 the default date is *yesterday*. No validation of past times or duration |
| Countdown to scheduled lab | PARTIAL | `App.jsx:153-166` |
| Elapsed timer | PARTIAL | `App.jsx:136-150`; based on client clock vs DB time (timezone risk, see database-audit) |
| Stop / cancel session | PARTIAL | `App.jsx:217-231` (inherits backend defect B5) |
| Active student count + cards | PARTIAL | `App.jsx:401-522` |
| Student detail modal: commands | PARTIAL | Raw text dump. Commands display with literal quotes because of a script defect (see monitoring-audit) |
| Student detail modal: files | PARTIAL | `parseFileLogs` (`App.jsx:233-281`) groups by **basename only**, so `a/main.c` and `b/main.c` merge. Shows duplicate events when backend and student share a filesystem |
| Search USN box | **MISSING** (UI only) | `App.jsx:450-454`: input has no `value`/`onChange`, filters nothing |
| Attendance panel | PARTIAL | `App.jsx:524-539`: present-only, after lab ends |
| Absent list | MISSING | — |
| Lab history / student history | MISSING | README claims it; no UI |
| Student registry management | MISSING | — |
| Export / reports | MISSING | — |
| Time adjustment UI | MISSING | Backend endpoint exists, no UI |

## Code-quality findings

- **Monolith component**: 20+ `useState`, 6 `useEffect`. Hard to test or extend.
- Heavy inline styles mixed with CSS classes; hard-coded colours bypass the CSS variables.
- Dead code: `toggleLab` (`App.jsx:291`), `loading` only partially used, `fix.py`.
- `useEffect` dependency arrays omit `handleLogout`/`BACKEND_URL` (stale-closure lint issues; harmless today).
- The logout button uses the same `Power` icon as Start/Stop, which is confusing.
- XSS: React escapes text, and log content is rendered as text, so the current exposure is low. The token in `localStorage` would be exposed by any future XSS.
- No loading or error states for most actions. No accessibility labels on icon buttons except `title`.
- `labActive` is held both as server-derived state and as locally-set state, so the two can diverge between polls.

## Quality rating

| Criterion | Rating |
|---|---|
| Organisation / modularity | Poor (single component) |
| Separation of concerns | Poor (API, parsing, timers and view in one function) |
| Error handling | Poor (silent catches) |
| UX completeness | Fair for the core flow; several advertised features absent |
| Maintainability | Fair now, degrades quickly with growth |
