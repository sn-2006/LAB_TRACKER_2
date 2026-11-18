#!/bin/bash
# ============================================================
#  Lab Monitoring System — File Tracker
#  Communicates with central backend only (no local DB needed).
#  Args: $1=SESSION_ID  $2=WATCH_DIR  $3=BACKEND_URL
# ============================================================
source "$(dirname "$0")/config.sh"
SESSION_ID=$1
WATCH_DIR=${2:-"."}
BACKEND_URL=${3:-${BACKEND_URL}}
SESSION_START=$(date +%s)

# 🔒 Exit if session_id missing
if [ -z "$SESSION_ID" ]; then
  echo "Error: SESSION_ID not provided. Exiting..."
  exit 1
fi

echo "File tracking started for session $SESSION_ID"

STATE_FILE=$(mktemp)
touch "$STATE_FILE"

# Helper: send a log entry to the central backend
send_log() {
  local CONTENT="$1"
  # Escape for JSON: replace backslash, double-quote, newline, carriage return, tab
  local ESCAPED=$(printf '%s' "$CONTENT" \
    | sed 's/\\/\\\\/g' \
    | sed 's/"/\\"/g' \
    | sed ':a;N;$!ba;s/\n/\\n/g' \
    | sed 's/\r/\\r/g' \
    | sed 's/\t/\\t/g')
  curl -s -X POST "$BACKEND_URL/api/log-file" \
    -H "Content-Type: application/json" \
    -d "{\"session_id\": $SESSION_ID, \"content\": \"$ESCAPED\"}" \
    > /dev/null 2>&1
}

while true
do
  # 🔒 Heartbeat: check backend reachability instead of local DB
  HEALTH=$(curl -s -o /dev/null -w "%{http_code}" "$BACKEND_URL/api/health" 2>/dev/null)
  if [ "$HEALTH" != "200" ]; then
    echo "Backend unreachable (HTTP $HEALTH). Exiting..."
    exit 1
  fi

  # Get current list of files
  TEMP_CURRENT=$(mktemp)
  find "$WATCH_DIR" -type f ! -path "*/.*" ! -path "*/node_modules/*" 2>/dev/null | while read -r f; do
    if file -I "$f" 2>/dev/null | grep -Eq "text/|inode/x-empty"; then
      echo "$f" >> "$TEMP_CURRENT"
    fi
  done

  # Check for deleted files
  while IFS='|' read -r old_file old_hash; do
    [ -z "$old_file" ] && continue
    if ! grep -Fxq "$old_file" "$TEMP_CURRENT" 2>/dev/null; then
      ENTRY="DELETED: $old_file"
      echo "$ENTRY"
      send_log "$ENTRY"
    fi
  done < "$STATE_FILE"

  TEMP_NEW_STATE=$(mktemp)

  # Check for created/modified files
  while IFS= read -r file; do
    [ -z "$file" ] && continue

    CONTENT=$(head -n 200 "$file" 2>/dev/null)
    HASH=$(echo "$CONTENT" | md5)

    echo "$file|$HASH" >> "$TEMP_NEW_STATE"

    # Find old hash
    OLD_HASH=""
    if grep -q "^${file}|" "$STATE_FILE" 2>/dev/null; then
      OLD_HASH=$(grep "^${file}|" "$STATE_FILE" | cut -d'|' -f2)
    fi

    if [ "$OLD_HASH" != "$HASH" ]; then
      if [ -z "$OLD_HASH" ]; then
        EVENT_LINE="CREATED: $file"
      else
        EVENT_LINE="MODIFIED: $file"
      fi
      echo "$EVENT_LINE"
      send_log "$EVENT_LINE"
      send_log "----- CONTENT START -----"
      send_log "$CONTENT"
      send_log "----- CONTENT END -----"
    fi
  done < "$TEMP_CURRENT"

  # Update state
  mv "$TEMP_NEW_STATE" "$STATE_FILE"
  rm -f "$TEMP_CURRENT"

  # 🔒 Failsafe: stop after 1 hour
  CURRENT_TIME=$(date +%s)
  ELAPSED=$((CURRENT_TIME - SESSION_START))

  if [ "$ELAPSED" -gt 3600 ]; then
    echo "Session timeout reached. Exiting tracker..."
    rm -f "$STATE_FILE"
    exit 0
  fi

  sleep 10
done