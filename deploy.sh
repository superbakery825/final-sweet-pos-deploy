#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Linux VPS production deployment script for Sweet POS
APP_DIR="/opt/sweet-pos"
cd "${APP_DIR}"

# 1. Install/upgrade Python dependencies
./venv/bin/pip install --upgrade -r requirements.txt

# 2. Apply Alembic database migrations
./venv/bin/alembic -c backend/alembic.ini upgrade head

# 3. Build React frontend
cd frontend
npm ci
npm run build
cd ..

# 4. Ensure no legacy automatic backup cron jobs or systemd timers remain active
if crontab -l >/dev/null 2>&1; then
  crontab -l | grep -v 'pg_backup_cron\.sh' | crontab - || true
fi
sudo rm -f /etc/cron.d/sweet-pos-backup /etc/cron.daily/sweet-pos-backup
sudo systemctl disable --now pos-backup.timer pos-backup.service >/dev/null 2>&1 || true

# 5. Restart systemd service & reload Nginx
sudo systemctl daemon-reload
sudo systemctl restart pos-backend.service
sudo nginx -t && sudo systemctl reload nginx

echo "Sweet POS deployment complete."
