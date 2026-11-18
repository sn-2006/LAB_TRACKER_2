#!/bin/bash
# ============================================================
#  CENTRAL BACKEND CONFIGURATION
#  Edit BACKEND_URL to point to the teacher's machine IP.
#  Example: http://192.168.1.100:3001
# ============================================================
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -f "$ROOT_DIR/.env" ]; then
    export $(grep -v '^#' "$ROOT_DIR/.env" | xargs)
fi
BACKEND_URL="$LAB_BACKEND_URL"
