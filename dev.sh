#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ ! -x "$ROOT_DIR/backend/.venv/bin/uvicorn" ]; then
  echo "Backend venv not found. Run setup in backend/ first (see backend/README.md)." >&2
  exit 1
fi

if [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then
  echo "Frontend dependencies not installed. Run 'cd frontend && npm install' first." >&2
  exit 1
fi

cleanup() {
  trap - INT TERM EXIT
  kill 0 2>/dev/null || true
}
trap cleanup INT TERM EXIT

(
  cd "$ROOT_DIR/backend"
  exec .venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
) &

(
  cd "$ROOT_DIR/frontend"
  exec npm run dev
) &

echo "Running backend (http://127.0.0.1:8000) and frontend (http://localhost:5173) concurrently. Press Ctrl+C to stop both."
wait
