#!/usr/bin/env bash
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
VPS_IP="${VPS_IP:-198.74.52.69}"
APP_DIR="/var/www/pos"

echo "==> [1/3] Installing & enabling Fail2Ban for SSH protection..."
apt-get update -y
apt-get install -y fail2ban
systemctl enable --now fail2ban

echo "==> [2/3] Applying hardened & Gzip-optimized Nginx configuration..."
cat << NGINX > /etc/nginx/sites-available/sweet-pos
limit_req_zone \$binary_remote_addr zone=api_limit:10m rate=30r/s;

map \$http_upgrade \$connection_upgrade {
    default upgrade;
    ''      '';
}

upstream pos_backend {
    server 127.0.0.1:8000;
    keepalive 32;
}

server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ${VPS_IP} _;

    server_tokens off;
    client_max_body_size 110M;

    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_min_length 256;
    gzip_types text/plain text/css text/xml application/json application/javascript application/rss+xml image/svg+xml;

    location ~ /\.(?!well-known).* { deny all; access_log off; log_not_found off; }
    location ^~ /backups/ { deny all; return 404; }

    root ${APP_DIR}/frontend/dist;
    index index.html;

    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss: http: https:; frame-ancestors 'none'; object-src 'none';" always;
    }

    location / {
        add_header Cache-Control "no-cache, must-revalidate" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss: http: https:; frame-ancestors 'none'; object-src 'none';" always;
        try_files \$uri \$uri/ /index.html;
    }

    location ~* \.(?:css|js|woff2?|svg|png|jpg|jpeg|gif|ico)\$ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options "nosniff" always;
        access_log off;
    }

    location = /api {
        proxy_pass http://pos_backend/api;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_hide_header Strict-Transport-Security;
    }

    location /api/ {
        limit_req zone=api_limit burst=20 nodelay;
        proxy_pass http://pos_backend;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_hide_header Strict-Transport-Security;
        proxy_connect_timeout 300s;
        proxy_send_timeout 300s;
        proxy_read_timeout 300s;
        proxy_buffering off;
    }

    location = /health {
        proxy_pass http://pos_backend/health;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_hide_header Strict-Transport-Security;
        access_log off;
    }
}
NGINX

echo "==> [3/3] Testing & reloading Nginx and verifying permissions..."
if id -u pos_app >/dev/null 2>&1 && [ -d "${APP_DIR}" ]; then
  chown -R pos_app:pos_app "${APP_DIR}"
  chmod 755 "${APP_DIR}"
  [ -f "${APP_DIR}/.env" ] && chmod 640 "${APP_DIR}/.env"
fi

ln -sf /etc/nginx/sites-available/sweet-pos /etc/nginx/sites-enabled/sweet-pos
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "Hardening complete: Fail2Ban active, Gzip enabled, headers & keepalive optimized."
