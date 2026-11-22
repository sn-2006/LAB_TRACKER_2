#!/bin/bash
# LEGACY (transition only, D8-6): the pre-Phase 8 student flow, kept for rollback. It needs the backend
# started with LEGACY_STUDENT_API=true and has the known weaknesses listed in docs/audit/backend-audit.md.
# The supported student launcher is scripts/start_lab.sh (Node agent).
# ============================================================
#  Lab Monitoring System — Student Session Script
#  Communicates with central backend only (no local DB needed).
#  Set LAB_BACKEND_URL env var or edit scripts/config.sh to
#  point to the teacher's machine IP/port.
# ============================================================

# Load central backend URL
# The helper scripts (config.sh, track_files.sh) stay in scripts/.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
source "$SCRIPT_DIR/config.sh"

# Ensure sessions directory exists (used for local log file caching)
mkdir -p "$BASE_DIR/sessions"

# 1. Identify student by OS login
LOGIN_ID=$(whoami)

# ── START SESSION via API ────────────────────────────────────
# This single call handles:
#   - Student lookup (login_id → USN)
#   - Lab session active check
#   - Duplicate session prevention
#   - Session row creation
#   - Returns: { session_id } or { error }
# We use a temporary file to separate HTTP body and status code securely on all platforms
RESPONSE_FILE=$(mktemp)
HTTP_CODE=$(curl -s -w "%{http_code}" -o "$RESPONSE_FILE" -X POST "$BACKEND_URL/api/start-session" \
  -H "Content-Type: application/json" \
  -d "{\"login_id\": \"$LOGIN_ID\"}")

HTTP_BODY=$(cat "$RESPONSE_FILE")
rm -f "$RESPONSE_FILE"

if [ "$HTTP_CODE" != "200" ]; then
  ERROR_MSG=$(echo "$HTTP_BODY" | grep -o '"error":"[^"]*"' | cut -d'"' -f4)
  echo "${ERROR_MSG:-Error: Could not start session (HTTP $HTTP_CODE)}"
  echo "Debug: HTTP Body: $HTTP_BODY"
  exit 1
fi

SESSION_ID=$(echo "$HTTP_BODY" | grep -o '"session_id":[0-9]*' | grep -o '[0-9]*')

if [ -z "$SESSION_ID" ]; then
  echo "Failed to create session (no session_id returned)."
  echo "Debug: HTTP Code: $HTTP_CODE"
  echo "Debug: HTTP Body: $HTTP_BODY"
  exit 1
fi

# 3. Separate Directories: Assign unique directory per user
USER_DIR="$BASE_DIR/lab_users/$LOGIN_ID"
mkdir -p "$USER_DIR"

# 5. Define local log file paths (backend also writes here via API)
LOG_FILE="$BASE_DIR/sessions/${SESSION_ID}.log"
COMMAND_LOG="$BASE_DIR/sessions/${SESSION_ID}_commands.log"

# 7. Start file tracking in background pointing to their isolated folder
"$SCRIPT_DIR/track_files.sh" "$SESSION_ID" "$USER_DIR" "$BACKEND_URL" > "$LOG_FILE" 2>&1 &
TRACK_PID=$!

echo "Session started (ID: $SESSION_ID)"
echo "File tracking started..."

# 4. Session Termination (CRITICAL): call API to mark logout
cleanup() {
  curl -s -X POST "$BACKEND_URL/api/end-session" \
    -H "Content-Type: application/json" \
    -d "{\"session_id\": $SESSION_ID}" > /dev/null 2>&1
  
  # Terminate tracking daemon
  kill $TRACK_PID 2>/dev/null
  kill $POLLER_PID 2>/dev/null
}

trap cleanup EXIT SIGINT SIGTERM SIGHUP

# Start natively bound isolated terminal 
cd "$USER_DIR" || exit 1

touch "$COMMAND_LOG"

# Command logging hook — sends each command to backend API
RCFILE="$USER_DIR/.bash_init"
# Use a wrapper function so BACKEND_URL and SESSION_ID are available inside
cat > "$RCFILE" << BASHRC
_lab_log_cmd() {
  local CMD="\$BASH_COMMAND"
  # Skip internal/trap commands and the logging call itself
  [[ "\$CMD" == _lab_log_cmd* ]] && return
  curl -s -X POST "${BACKEND_URL}/api/log-command" \\
    -H "Content-Type: application/json" \\
    -d "{\"session_id\": ${SESSION_ID}, \"command\": \$(echo -n \"\$CMD\" | python3 -c 'import sys,json; print(json.dumps(sys.stdin.read()))')}" \\
    > /dev/null 2>&1 &
}
trap '_lab_log_cmd' DEBUG
BASHRC

# --- Background Poller: checks if teacher stopped the session ---
(
  while true; do
    sleep 5
    CURRENT=$(curl -s "$BACKEND_URL/api/current-lab" 2>/dev/null)
    # If API returns null or empty, session has ended
    if [ "$CURRENT" = "null" ] || [ -z "$CURRENT" ]; then
      echo -e "\n\n[System] Session ended by teacher. Exiting..." > /dev/tty
      kill -SIGHUP $$ 2>/dev/null
      exit 0
    fi
  done
) &
POLLER_PID=$!

bash --rcfile "$RCFILE"
