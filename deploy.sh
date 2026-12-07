#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Linux VPS production deployment script for Sweet POS
APP_DIR="/var/www/pos"
cd "${APP_DIR}"

# 0. Pull latest changes from main branch (if git repository)
if [ -d "${APP_DIR}/.git" ]; then
  git -c safe.directory="${APP_DIR}" pull origin main
fi

# 1. Install pinned Python dependencies (no --upgrade to prevent unexpected breaking changes)
./venv/bin/pip install -r requirements.txt

# 2. Apply Alembic database migrations
./venv/bin/alembic -c backend/alembic.ini upgrade head

# 3. Build React frontend
cd frontend
npm ci
npm run build
cd ..

# 4. Enforce least-privilege ownership (code read-only for pos_app; backups writable; frontend/dist readable by Nginx)
if id -u pos_app >/dev/null 2>&1; then
  mkdir -p "${APP_DIR}/backups"
  sudo chown -R root:pos_app "${APP_DIR}"
  sudo chmod 755 "${APP_DIR}" "${APP_DIR}/frontend"
  sudo chmod -R a+rX "${APP_DIR}/frontend/dist"
  [ -f "${APP_DIR}/.env" ] && sudo chown root:pos_app "${APP_DIR}/.env" && sudo chmod 640 "${APP_DIR}/.env"
  sudo chown -R pos_app:pos_app "${APP_DIR}/backups"
  sudo chmod 750 "${APP_DIR}/backups"
fi

# 5. Ensure no legacy automatic backup cron jobs or systemd timers remain active
if crontab -l >/dev/null 2>&1; then
  crontab -l | grep -v 'pg_backup_cron\.sh' | crontab - || true
fi
sudo rm -f /etc/cron.d/sweet-pos-backup /etc/cron.daily/sweet-pos-backup
sudo systemctl disable --now pos-backup.timer pos-backup.service >/dev/null 2>&1 || true

# 6. Restart systemd service, verify health, & reload Nginx
sudo systemctl daemon-reload
sudo systemctl restart pos-backend.service
HEALTH_OK=0
for i in $(seq 1 15); do
  if curl -sf http://127.0.0.1:8000/health >/dev/null; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done
[ "${HEALTH_OK}" -eq 1 ] || { echo "ERROR: Backend health check failed after restart!"; exit 1; }
sudo nginx -t && sudo systemctl reload nginx

echo "Sweet POS deployment complete."
