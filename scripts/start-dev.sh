#!/usr/bin/env sh
set -e
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR/.."
export PORT=3050
echo "Starting single-port mode on http://localhost:$PORT"
npm run build:web
npm run dev:server
