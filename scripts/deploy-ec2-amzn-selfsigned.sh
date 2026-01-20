#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/GBM-Perceptor-NPM"
REPO_URL="https://github.com/hcriberion/GBM-Perceptor-NPM.git"
AWS_REGION="${AWS_REGION:-}"
SG_ID="${SG_ID:-}"
ALLOWED_CIDR="${ALLOWED_CIDR:-}"

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (sudo)."
  exit 1
fi

# 1) Base packages
sudo dnf update -y
sudo dnf install -y git tar gzip nginx openssl
sudo systemctl enable nginx

# 2) Node.js 18
curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo dnf install -y nodejs

# 3) Build tools + FFmpeg + Chromium
sudo dnf groupinstall -y "Development Tools"
sudo dnf install -y ffmpeg chromium

# Optional: Security group allowlist for port 443 (requires AWS CLI + credentials)
if [[ -n "$SG_ID" && -n "$ALLOWED_CIDR" && -n "$AWS_REGION" ]]; then
  if ! command -v aws >/dev/null 2>&1; then
    sudo dnf install -y awscli
  fi
  aws ec2 authorize-security-group-ingress \
    --region "$AWS_REGION" \
    --group-id "$SG_ID" \
    --protocol tcp \
    --port 443 \
    --cidr "$ALLOWED_CIDR" || true
fi

# 4) App checkout
if [[ ! -d "$APP_DIR" ]]; then
  sudo mkdir -p "$APP_DIR"
  sudo chown -R "$SUDO_USER:$SUDO_USER" "$APP_DIR"
  sudo -u "$SUDO_USER" git clone "$REPO_URL" "$APP_DIR"
fi

# 5) Install dependencies
cd "$APP_DIR"
sudo -u "$SUDO_USER" npm install
sudo -u "$SUDO_USER" bash -c "cd scripts && npm install --legacy-peer-deps"

# 6) Perceptor self-signed certs (internal HTTPS)
if [[ ! -f "$APP_DIR/server.key" || ! -f "$APP_DIR/server.cert" ]]; then
  openssl req -x509 -nodes -newkey rsa:2048 \
    -keyout "$APP_DIR/server.key" -out "$APP_DIR/server.cert" -days 365 \
    -subj "/CN=localhost"
fi

# 7) Nginx self-signed certs
sudo mkdir -p /etc/nginx/ssl
if [[ ! -f /etc/nginx/ssl/perceptor.key || ! -f /etc/nginx/ssl/perceptor.crt ]]; then
  openssl req -x509 -nodes -newkey rsa:2048 \
    -keyout /etc/nginx/ssl/perceptor.key \
    -out /etc/nginx/ssl/perceptor.crt \
    -days 365 \
    -subj "/CN=perceptor-local"
fi

cat <<'NGINX' > /etc/nginx/conf.d/perceptor.conf
server {
    listen 443 ssl;
    server_name _;

    ssl_certificate     /etc/nginx/ssl/perceptor.crt;
    ssl_certificate_key /etc/nginx/ssl/perceptor.key;

    location / {
        proxy_pass https://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_ssl_verify off;
    }
}
NGINX

nginx -t
systemctl restart nginx

# 8) PM2
sudo npm install -g pm2
sudo -u "$SUDO_USER" pm2 start "$APP_DIR/start.js" --name perceptor
pm2 startup systemd -u "$SUDO_USER" --hp "/home/$SUDO_USER"
sudo -u "$SUDO_USER" pm2 save

cat <<'DONE'
Deployment complete.
Access via: https://<ec2-public-dns>
Note: browser will warn about self-signed cert.
DONE
