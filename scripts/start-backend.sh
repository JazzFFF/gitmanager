#!/usr/bin/env sh
set -e
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR/.."
export PORT=8050
echo "Starting backend on http://localhost:$PORT"
npm run dev:server
