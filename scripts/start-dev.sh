#!/usr/bin/env sh
set -e
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR/.."
export PORT=8050
echo "Starting full stack (frontend 3050, backend 8050)"
npm run dev
