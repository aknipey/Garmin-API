#!/usr/bin/env bash
# Start the Pacelab API (:8000) and web app (:5173). Ctrl+C stops both.
ROOT="$(cd "$(dirname "$0")" && pwd)"
if [ ! -x "$ROOT/backend/.venv/bin/uvicorn" ] || [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "First run: installing dependencies (npm run setup)…"
  (cd "$ROOT" && npm run setup) || exit 1
fi
cleanup() { trap - INT TERM EXIT; kill -TERM 0 2>/dev/null; exit 0; }
trap cleanup INT TERM EXIT
(cd "$ROOT/backend" && exec .venv/bin/uvicorn app.main:app --port 8000 --reload) &
(cd "$ROOT/frontend" && exec npx vite --port 5173) &
echo "Pacelab → http://localhost:5173"
wait
