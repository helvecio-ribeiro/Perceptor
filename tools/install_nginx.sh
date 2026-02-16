#!/usr/bin/env bash
set -euo pipefail

# Installs nginx + mkcert (via Homebrew), creates certs for perceptor.internal,
# configures nginx as a reverse proxy, and ensures Perceptor HTTPS certs exist.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="$ROOT_DIR/tools/certs"
HOSTNAME="perceptor.internal"
CERT_PATH="$CERT_DIR/${HOSTNAME}.pem"
KEY_PATH="$CERT_DIR/${HOSTNAME}-key.pem"

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew not found. Install it first, then re-run this script."
  exit 1
fi

BREW_PREFIX="$(brew --prefix)"
NGINX_ETC_DIR="$BREW_PREFIX/etc/nginx"
NGINX_SERVERS_DIR="$NGINX_ETC_DIR/servers"
NGINX_CONF="$NGINX_ETC_DIR/nginx.conf"
NGINX_SITE_CONF="$NGINX_SERVERS_DIR/perceptor.conf"

echo "==> Installing nginx and mkcert (if needed)"
brew list nginx >/dev/null 2>&1 || brew install nginx
brew list mkcert >/dev/null 2>&1 || brew install mkcert

echo "==> Installing local CA (mkcert)"
mkcert -install

echo "==> Creating TLS cert for ${HOSTNAME}"
mkdir -p "$CERT_DIR"
mkcert -cert-file "$CERT_PATH" -key-file "$KEY_PATH" "$HOSTNAME"

echo "==> Ensuring Perceptor HTTPS certs exist (server.cert/server.key)"
if [[ ! -f "$ROOT_DIR/server.cert" || ! -f "$ROOT_DIR/server.key" ]]; then
  echo "Generating self-signed cert for Perceptor (localhost) ..."
  openssl req -x509 -nodes -newkey rsa:2048 \
    -keyout "$ROOT_DIR/server.key" \
    -out "$ROOT_DIR/server.cert" \
    -days 825 \
    -subj "/CN=localhost" >/dev/null 2>&1
fi

echo "==> Configuring nginx site: $NGINX_SITE_CONF"
mkdir -p "$NGINX_SERVERS_DIR"
NGINX_CERT_PATH="$CERT_PATH"
NGINX_KEY_PATH="$KEY_PATH"

cat > "$NGINX_SITE_CONF" <<EOF
server {
  listen 80;
  server_name ${HOSTNAME};
  return 301 https://\$host\$request_uri;
}

server {
  listen 443 ssl;
  server_name ${HOSTNAME};

  ssl_certificate     "${NGINX_CERT_PATH}";
  ssl_certificate_key "${NGINX_KEY_PATH}";

  location / {
    proxy_pass https://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_ssl_verify off;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
EOF

if [[ -f "$NGINX_CONF" ]]; then
  if ! rg -q "include .*nginx/servers/\\*;|include[[:space:]]+servers/\\*;" "$NGINX_CONF" >/dev/null 2>&1; then
    echo "==> Adding servers include to nginx.conf"
    tmp="$(mktemp)"
    awk -v inc="    include ${NGINX_SERVERS_DIR}/*;" '
      $0 ~ /^http[[:space:]]*{/ {
        print;
        print inc;
        next;
      }
      { print }
    ' "$NGINX_CONF" > "$tmp"
    mv "$tmp" "$NGINX_CONF"
  fi
else
  echo "Warning: nginx.conf not found at $NGINX_CONF"
fi

echo "==> Checking nginx config"
nginx -t

echo "==> Starting nginx"
brew services start nginx

cat <<EOF

Done.

Why nginx for local deployments:
- Gives you HTTPS on port 443 with a trusted cert (no browser warnings).
- Keeps Perceptor on localhost:3000 and hides it behind a reverse proxy.
- Lets you control access later (IP allowlist, auth) without changing the app.

Next steps:
1) Ensure ${HOSTNAME} resolves to this Mac mini (DNS or /etc/hosts).
2) Start Perceptor in another terminal:
   npm install
   npm start

Access the app at: https://${HOSTNAME}

Hosts file (Mac):
  sudo sh -c 'echo "IP_ADDRESS ${HOSTNAME}" >> /etc/hosts'
  sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder

Hosts file (Windows - run as Administrator):
  Add this line to C:\\Windows\\System32\\drivers\\etc\\hosts
    IP_ADDRESS ${HOSTNAME}
  Then flush DNS: ipconfig /flushdns
EOF
