#!/usr/bin/env sh
set -e
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR/.."
export PORT=8050
echo "Starting backend on http://localhost:$PORT"
echo "Installing Python backend dependencies..."
pip install -r backend_django/requirements.txt
npm run dev:server
