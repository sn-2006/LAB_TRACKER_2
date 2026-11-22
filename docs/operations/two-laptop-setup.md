# Two-laptop setup (teacher laptop + student laptop on one LAN)

Target layout (`docs/design/diagrams/dep-two-laptop-lan.puml`):

| Laptop | Runs | Needs |
|---|---|---|
| Teacher | PostgreSQL, backend (`backend/server.js`, port 3001), dashboard (Vite, port 5173) | Node.js ≥ 20, PostgreSQL ≥ 14, this repository |
| Student | Lab Monitoring Agent (`agent/`, started by `scripts/start_lab.*`) | Node.js ≥ 20, Bash (Linux/macOS/WSL/Git Bash) or Windows PowerShell 5.1+, a copy of this repository (only `agent/` and `scripts/` are used) |

Both laptops must be on the same network (same Wi-Fi or switch), and the network must allow laptops to reach each other. Guest or "client isolation" Wi-Fi blocks this. A phone hotspot usually works.

## 1. Teacher laptop

1. **Database.** Use the live `lab_tracker` database only after the rollout in `docs/operations/migration-runbook.md` (steps L1–L9) has been approved and carried out. For a rehearsal, create a separate database whose name ends in `_test` (`npm run migrate -- up` with `PGDATABASE=<name>_test`), never `lab_tracker`.
2. **Backend configuration.** Copy `backend/.env.example` to `backend/.env` and set at least:
   - `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`
   - `JWT_SECRET`: generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
   - `HOST=0.0.0.0` (default) so the student laptop can connect
   - `LEGACY_STUDENT_API=false` (default). The old `start_lab.sh` flow is not needed.
3. **Install and start:**
   ```bash
   cd backend && npm ci && npm start
   ```
   The start-up output prints `Network: http://<teacher-ip>:3001`. Note this address.
4. **Firewall (Windows).** Allow inbound TCP 3001 on the *Private* network profile, for example:
   `New-NetFirewallRule -DisplayName "Lab Tracker 3001" -Direction Inbound -Protocol TCP -LocalPort 3001 -Profile Private -Action Allow` (elevated PowerShell). Make sure the Wi-Fi network is set to *Private*. On Linux, `sudo ufw allow 3001/tcp` if ufw is active.
5. **Dashboard:**
   ```bash
   cd frontend && npm ci && npm run dev
   ```
   Open `http://localhost:5173` on the teacher laptop. The dashboard calls the backend at `VITE_BACKEND_URL` (default `http://localhost:3001`). If you open the dashboard through the LAN address instead, add that origin to `CORS_ORIGINS` and restart the backend.
6. **Accounts.**
   - Teacher passwords are bcrypt-hashed (`npm run hash-teacher-passwords` during the rollout).
   - Each student needs a password, set by the teacher with `npm run set-password -- --role student --login-id <login-id> --database lab_tracker --yes --backup-verified` (runbook step L6). The password is typed twice at a hidden prompt and never echoed.
   - Students log in with their `login_id` (shown on the dashboard's History tab) and that password.
7. **Check from the teacher laptop:** `curl http://<teacher-ip>:3001/api/health` returns `{"status":"ok",...}`.

## 2. Student laptop

1. Install Node.js 20 or newer (`node --version`).
2. Copy the repository (or at least `agent/` and `scripts/`) to the laptop.
3. Check the connection: `curl http://<teacher-ip>:3001/api/health` (PowerShell: `Invoke-RestMethod http://<teacher-ip>:3001/api/health`).
4. Optional: put `LAB_BACKEND_URL=http://<teacher-ip>:3001` into the repository `.env`, so that `--backend` is not needed.
5. When the teacher has started a lab:
   - Linux / macOS / WSL / Git Bash: `scripts/start_lab.sh --backend http://<teacher-ip>:3001`
   - Windows: double-click `scripts\start_lab.cmd`, or `powershell -ExecutionPolicy Bypass -File scripts\start_lab.ps1 --backend http://<teacher-ip>:3001`
6. Enter the login ID (the OS user name is offered) and the password. A terminal opens in `lab_users/<login-id>`. Work there. Type `exit` to leave.

If no lab is active, the agent prints when the next lab starts and exits (exit code 3). Other exit codes are listed in `agent/README.md`.

## 3. What the teacher sees

- **Live monitor:** one card per connected student, labelled *Active* or *Connection lost* (no heartbeat for `HEARTBEAT_STALE_SECONDS`). Click a card to see the timeline:
  - commands with folder, exit status, and *redacted* / *truncated* markers;
  - files grouped by path (created / modified / deleted, size, fingerprint; no contents);
  - monitoring-gap notes.
- **Attendance:** provisional while the lab runs, final after it ends: present / late / partial / absent with connected minutes.
- **History tab:**
  - past labs with attendance counts;
  - per-lab attendance with links to each student's recorded activity;
  - student search by USN, name or login ID, with each student's lab history.

## 4. Troubleshooting

| Symptom | Check |
|---|---|
| Agent: "teacher laptop not reachable" (exit 2) | Same network? `curl http://<teacher-ip>:3001/api/health` from the student laptop; firewall rule; backend running with `HOST=0.0.0.0` |
| Dashboard shows "Network error: the backend is not reachable" | Backend running? `VITE_BACKEND_URL` correct? |
| Dashboard login fails with a CORS error in the browser console | Add the dashboard origin to `CORS_ORIGINS` |
| Agent: login failed (exit 4) | Student password set with `set-password`? Five failed attempts lock the login ID for `LOGIN_RATE_LIMIT_WINDOW_SECONDS` (default 5 min) |
| Card shows *Connection lost* | Student laptop asleep or off the network. Within `RECONNECT_GRACE_SECONDS` (5 min) it resumes automatically; later, the student starts the agent again and continues in the same lab |
| Agent exits with code 5 (revoked) | The student logged in on another computer, or the teacher ended the lab |
