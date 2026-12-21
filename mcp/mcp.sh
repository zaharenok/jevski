#!/usr/bin/env bash
# Jevski MCP bridge: start if not running, then health-check.
# Usage: ./mcp.sh              # start server (if needed) and verify
#        ./mcp.sh stop         # stop the server on :8766
#        ./mcp.sh install      # macOS: install launchd daemon — runs permanently (survives reboot)
#        ./mcp.sh uninstall    # macOS: stop and remove the daemon
set -euo pipefail

PORT="${JEV_PORT:-8766}"
DIR="$(cd "$(dirname "$0")" && pwd)"
HEALTH="http://localhost:${PORT}/health"

healthy() { curl -sf -m 2 "$HEALTH" >/dev/null 2>&1; }

case "${1:-start}" in
  install)
    exec node "$DIR/jev-mcp.js" --install-daemon
    ;;
  uninstall)
    exec node "$DIR/jev-mcp.js" --uninstall-daemon
    ;;
  stop)
    pids=$(lsof -tnP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)
    if [ -n "$pids" ]; then
      kill $pids && echo "Stopped jev-mcp (pid $pids) on :$PORT"
    else
      echo "Nothing listening on :$PORT"
    fi
    ;;
  status)
    if healthy; then echo "OK: $HEALTH"; curl -s "$HEALTH"; echo
    else echo "DOWN: no server on :$PORT — run ./mcp.sh"; exit 1; fi
    ;;
  *)
    if healthy; then
      echo "Already running: $HEALTH"
      curl -s "$HEALTH"; echo
      exit 0
    fi
    echo "Starting jev-mcp.js on :$PORT (log: /tmp/jev-mcp.log)…"
    nohup node "$DIR/jev-mcp.js" >/tmp/jev-mcp.log 2>&1 &
    for i in $(seq 1 20); do
      healthy && { echo "OK: $HEALTH"; curl -s "$HEALTH"; echo; exit 0; }
      sleep 0.3
    done
    echo "FAILED to start — log tail:"; tail -20 /tmp/jev-mcp.log; exit 1
    ;;
esac
