#!/usr/bin/env bash
# Student launcher (Linux, macOS, WSL, Git Bash): starts the Lab Monitoring Agent with a Bash shell.
#
#   scripts/start_lab.sh [--backend http://<teacher-ip>:3001] [other lab-agent options]
#
# The agent resolves the backend URL itself: --backend, then LAB_BACKEND_URL, then LAB_BACKEND_URL in the
# repository .env, then http://localhost:3001. Any option is passed through (see --help).
# The previous flow is kept as scripts/legacy/start_lab_legacy.sh (transition only).
set -u

MIN_NODE_MAJOR=20
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
AGENT="$ROOT_DIR/agent/bin/lab-agent.js"
NODE_BIN="${LAB_NODE:-node}"

if ! command -v "$NODE_BIN" >/dev/null 2>&1; then
  echo "Node.js $MIN_NODE_MAJOR or newer is required but was not found." >&2
  echo "Install it from https://nodejs.org (LTS) or your package manager, then run this script again." >&2
  exit 2
fi

NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null)"
case "$NODE_MAJOR" in
  ''|*[!0-9]*) echo "Could not determine the Node.js version of '$NODE_BIN'." >&2; exit 2 ;;
esac
if [ "$NODE_MAJOR" -lt "$MIN_NODE_MAJOR" ]; then
  echo "Node.js $MIN_NODE_MAJOR or newer is required (found $("$NODE_BIN" --version))." >&2
  exit 2
fi

if [ ! -f "$AGENT" ]; then
  echo "The lab agent was not found at $AGENT. Run this script from a complete copy of the repository." >&2
  exit 2
fi

# --shell bash first so that an explicit --shell given by the user still wins.
exec "$NODE_BIN" "$AGENT" --shell bash "$@"
