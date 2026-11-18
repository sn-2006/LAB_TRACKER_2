# 7. Cross-Platform Requirements

## 7.1 Platform support matrix (student side)

| Environment | Launcher | Shell hooked | File monitoring | Support level |
|---|---|---|---|---|
| Linux + Bash ≥ 4 | `scripts/start_lab.sh` | Bash | Node (Linux) | **Primary** |
| Windows 10/11 + Windows PowerShell 5.1 or PowerShell 7 | `scripts/start_lab.ps1` / `start_lab.cmd` | PowerShell | Node (Windows) | **Primary** |
| Windows + Git Bash | `scripts/start_lab.sh` | Bash (Git Bash) | Node (Windows) | Secondary |
| Windows + WSL 2 | `scripts/start_lab.sh` run **inside** WSL with Linux Node | Bash (WSL) | Node (Linux, WSL filesystem) | Secondary |
| Windows `cmd.exe` | — | — | — | Not supported |
| macOS | — | — | — | Not targeted (may work, untested) |

Teacher side: any OS that runs Node.js 20+ and PostgreSQL. The demo reference is the existing Windows teacher laptop.

## 7.2 Requirements (CP)

| ID | Pri | Requirement | Acceptance criterion |
|---|---|---|---|
| CP-01 | M | The agent shall run unchanged (same source) on Linux and Windows with Node.js ≥ 20 | Agent test suite passes on both OSes |
| CP-02 | M | A Bash hook shall support Linux, Git Bash and WSL using only Bash builtins and GNU coreutils (no Python, no curl in the hook) | Hook test passes in all three environments |
| CP-03 | M | A PowerShell hook shall support Windows PowerShell 5.1 and PowerShell 7, writing UTF-8 without BOM | Hook test passes on both. A record containing non-ASCII text round-trips exactly |
| CP-04 | M | The Windows launcher shall not require changing the machine execution policy (process-scope bypass only) | Works on a machine with the `Restricted` default policy |
| CP-05 | M | The agent shall normalise paths to workspace-relative POSIX form in events, regardless of OS or Git Bash path style | Same file edit yields identical `path` on all platforms |
| CP-06 | M | File detection shall not depend on OS-specific utilities (`file`, `md5`, `inotifywait`) | Code review; the Phase 0 defect cannot recur |
| CP-07 | M | The agent shall terminate the spawned shell **and its child processes** on lab end, on both OSes | Run a long `sleep` / `Start-Sleep` child, end the lab → no surviving processes |
| CP-08 | M | Line endings are not normalised: hashes are computed on raw bytes, and a CRLF/LF-only change is reported as a modification | Test |
| CP-09 | M | On an unsupported environment (`cmd.exe`, missing Bash/PowerShell, Node < 20) the launcher shall exit with a message naming the supported alternatives | Manual check per case |
| CP-10 | S | When running in WSL with the workspace under `/mnt/<drive>`, the agent shall warn that detection may be slower | Warning shown |
| CP-11 | M | The backend URL shall be configurable without editing code (`LAB_BACKEND_URL` in the root `.env`, or a launcher/agent argument) | Works with both mechanisms |
| CP-12 | S | Masked password input shall work in Windows Terminal, the classic console host, Git Bash (mintty) and Linux terminals | Manual check. If masking is impossible (e.g. some mintty setups), the agent tells the student to use an alternative terminal instead of echoing the password |

## 7.3 Two-laptop demonstration requirements (DEMO)

| ID | Requirement | Acceptance criterion |
|---|---|---|
| DEMO-01 | A runbook shall describe teacher-laptop IP discovery, the firewall rule for the backend port (Private profile), and the `LAB_BACKEND_URL` setting on the student laptop | Runbook followed from scratch succeeds |
| DEMO-02 | A connectivity pre-check (`/api/health` from the student laptop) shall be part of the launcher | Launcher reports reachable/unreachable before login |
| DEMO-03 | The demo shall cover one Windows + PowerShell student and one Linux/WSL + Bash student | Two-laptop test matrix recorded |
| DEMO-04 | A fallback network procedure (mobile hotspot) shall be documented for networks with client isolation | Documented |

## 7.4 Documented platform limitations

1. Bash hook timestamps are taken when the prompt returns (approximately the command's end time). PowerShell provides the actual start time.
2. Exit status: Bash `$?` is exact. In PowerShell, native programs report `$LASTEXITCODE` while cmdlets report only success or failure (`$?`). Both are recorded.
3. A student's own profile (`.bashrc`, PowerShell `$PROFILE`) is loaded first so the environment feels familiar. A profile that overrides `PROMPT_COMMAND` or `prompt` *after* the hook can disable capture.
4. Git Bash under mintty may not support hidden password input in all configurations (CP-12).
5. WSL: Windows-side edits to files under `/mnt/c` are detected only by periodic scan, which is slower.
6. `cmd.exe` and macOS are not supported.
7. All limitations of command capture (`docs/audit/monitoring-agent-design.md` §5.4) apply on every platform.
