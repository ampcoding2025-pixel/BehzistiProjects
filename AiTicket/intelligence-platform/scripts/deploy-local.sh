#!/usr/bin/env bash
# Production-style local deploy: API :8091 + Next :3010 (0.0.0.0)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/.tools/python312/python.exe"
API_PORT="${API_PORT:-8091}"
UI_PORT="${UI_PORT:-3010}"
API_TARGET="http://127.0.0.1:${API_PORT}"

kill_port() {
  local port="$1"
  local pids
  pids=$(netstat -ano 2>/dev/null | grep ":${port}" | grep LISTEN | awk '{print $NF}' | sort -u || true)
  for pid in $pids; do
    if [ -n "$pid" ] && [ "$pid" != "0" ]; then
      echo "Stopping PID $pid on :$port"
      taskkill //F //PID "$pid" 2>/dev/null || true
    fi
  done
}

echo "==> Stopping existing listeners on :$UI_PORT and :$API_PORT"
kill_port "$UI_PORT"
kill_port "$API_PORT"
sleep 2

echo "==> Building frontend"
cd "$ROOT/frontend"
npm run build

echo "==> Starting API on 0.0.0.0:$API_PORT"
cd "$ROOT/backend"
"$PY" -m uvicorn app.main:app --host 0.0.0.0 --port "$API_PORT" &
API_PID=$!
echo "API_PID=$API_PID"
sleep 3

echo "==> Starting UI on 0.0.0.0:$UI_PORT (proxy → $API_TARGET)"
cd "$ROOT/frontend"
INTELLIGENCE_API_PROXY_TARGET="$API_TARGET" npx next start -H 0.0.0.0 -p "$UI_PORT" &
UI_PID=$!
echo "UI_PID=$UI_PID"
sleep 3

echo "==> Health checks"
curl -sf "http://127.0.0.1:${API_PORT}/health" | head -c 200 || echo "API health failed"
echo
curl -sf -o /dev/null -w "UI HTTP %{http_code}\n" "http://127.0.0.1:${UI_PORT}/" || echo "UI failed"

echo "Deployed:"
echo "  UI  http://127.0.0.1:${UI_PORT}  (also http://10.0.28.31:${UI_PORT} if this host)"
echo "  API http://127.0.0.1:${API_PORT}/docs"
echo "  Keep this shell open, or use nohup / Windows service for permanence."
wait
