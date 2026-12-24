#!/usr/bin/env bash
# restart.sh — restart worker services without pulling new code
# Usage: bash restart.sh [worker|api|all]
set -euo pipefail

TARGET="${1:-all}"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

restart_service() {
  local svc="$1"
  log "Restarting ${svc}..."
  sudo systemctl restart "${svc}"
  sleep 2
  sudo systemctl is-active --quiet "${svc}" \
    && log "${svc}: ACTIVE" \
    || { log "ERROR: ${svc} failed to restart"; sudo journalctl -u "${svc}" -n 30 --no-pager; exit 1; }
}

case "${TARGET}" in
  worker) restart_service playwright-worker.service ;;
  api)    restart_service playwright-worker-remote-api.service ;;
  all)
    restart_service playwright-worker.service
    restart_service playwright-worker-remote-api.service
    ;;
  *)
    echo "Usage: $0 [worker|api|all]"
    exit 1
    ;;
esac

log "=== RESTART COMPLETE ==="
