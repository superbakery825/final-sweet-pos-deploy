#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Linux VPS production deployment script for Sweet POS
APP_DIR="/var/www/pos"
cd "${APP_DIR}"

# 0. Pull latest changes from main branch (if git repository)
if [ -d "${APP_DIR}/.git" ]; then
  git -c safe.directory="${APP_DIR}" pull origin main
fi

# 1. Install/upgrade Python dependencies
./venv/bin/pip install --upgrade -r requirements.txt

# 2. Apply Alembic database migrations
./venv/bin/alembic -c backend/alembic.ini upgrade head

# 3. Build React frontend
cd frontend
npm ci
npm run build
cd ..

# 4. Ensure proper ownership for dedicated service account
if id -u pos_app >/dev/null 2>&1; then
  mkdir -p "${APP_DIR}/backups"
  sudo chown -R pos_app:pos_app "${APP_DIR}"
  sudo chmod 755 "${APP_DIR}"
  [ -f "${APP_DIR}/.env" ] && sudo chmod 640 "${APP_DIR}/.env"
fi

# 5. Ensure no legacy automatic backup cron jobs or systemd timers remain active
if crontab -l >/dev/null 2>&1; then
  crontab -l | grep -v 'pg_backup_cron\.sh' | crontab - || true
fi
sudo rm -f /etc/cron.d/sweet-pos-backup /etc/cron.daily/sweet-pos-backup
sudo systemctl disable --now pos-backup.timer pos-backup.service >/dev/null 2>&1 || true

# 6. Restart systemd service & reload Nginx
sudo systemctl daemon-reload
sudo systemctl restart pos-backend.service
sudo nginx -t && sudo systemctl reload nginx

echo "Sweet POS deployment complete."
