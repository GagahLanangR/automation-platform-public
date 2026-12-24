#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${AUTOMATION_PLATFORM_ROOT:-/home/ubuntu/automation-platform}"
DASHBOARD_DIR="$APP_ROOT/apps/dashboard-web"
PM2_APP_NAME="project-runtime-url-audit-cleanup"
DRY_RUN="${PROJECT_RUNTIME_URL_INSTALL_DRY_RUN:-false}"

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN="true"
      ;;
    -h|--help)
      echo "Usage: PROJECT_RUNTIME_URL_INSTALL_DRY_RUN=true bash scripts/install-runtime-url-cleanup-pm2.sh"
      echo "       bash scripts/install-runtime-url-cleanup-pm2.sh --dry-run"
      exit 0
      ;;
    *)
      echo "Argumen tidak dikenal: $arg" >&2
      exit 1
      ;;
  esac
done

case "${DRY_RUN,,}" in
  1|true|yes|on)
    DRY_RUN="true"
    ;;
  *)
    DRY_RUN="false"
    ;;
esac

if [ ! -d "$DASHBOARD_DIR" ]; then
  echo "Dashboard directory tidak ditemukan: $DASHBOARD_DIR" >&2
  echo "Set AUTOMATION_PLATFORM_ROOT jika repo berada di path lain." >&2
  exit 1
fi

cd "$DASHBOARD_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js belum tersedia di VPS." >&2
  exit 1
fi

if [ "$DRY_RUN" = "false" ] && ! command -v pm2 >/dev/null 2>&1; then
  echo "PM2 belum tersedia. Install dulu: sudo npm install -g pm2" >&2
  exit 1
fi

if [ "$DRY_RUN" = "true" ]; then
  echo "[dry-run] Simulasi install PM2 cleanup runtime URL. Tidak ada proses PM2 yang akan dibuat/diubah."
  if ! command -v pm2 >/dev/null 2>&1; then
    echo "[dry-run] PM2 belum tersedia di environment ini; pengecekan PM2 dilewati untuk simulasi lokal."
  fi
fi

node <<'NODE'
const { loadEnvConfig } = require('@next/env');

loadEnvConfig(process.cwd());

const required = ['DATABASE_URL', 'HEALTH_SECRET'];
const missing = required.filter((name) => !String(process.env[name] || '').trim());

if (missing.length > 0) {
  console.error(`Env wajib belum lengkap: ${missing.join(', ')}`);
  process.exit(1);
}

console.log('Env cleanup runtime URL valid: DATABASE_URL=<set>, HEALTH_SECRET=<set>');

const alertWebhookSet = Boolean(String(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_WEBHOOK_URL || '').trim());
const alertThreshold = String(process.env.PROJECT_RUNTIME_URL_AUDIT_CLEANUP_ALERT_MIN_SCANNED_ROWS || '4000').trim();
console.log(`Alert webhook: ${alertWebhookSet ? '<set>' : '<not set>'}, scanned row threshold: ${alertThreshold}`);
NODE

node --check scripts/project-runtime-url-audit-cleanup.mjs

if [ "$DRY_RUN" = "true" ]; then
  echo "[dry-run] Akan menjalankan: pm2 start ecosystem.runtime-url.config.cjs --update-env"
  echo "[dry-run] Akan menjalankan: pm2 save"
  echo "[dry-run] Akan menjalankan: pm2 describe $PM2_APP_NAME"
  echo "[dry-run] Akan menjalankan: pm2 list"
  echo "[dry-run] Simulasi selesai. Jalankan tanpa --dry-run di VPS produksi untuk mengaktifkan cleanup."
  exit 0
fi

pm2 start ecosystem.runtime-url.config.cjs --update-env
pm2 save
pm2 describe "$PM2_APP_NAME" >/dev/null
pm2 list

echo "PM2 cleanup runtime URL aktif. Cek log:"
echo "pm2 logs $PM2_APP_NAME --lines 50"
