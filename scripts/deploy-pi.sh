#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root: sudo bash scripts/deploy-pi.sh"
  exit 1
fi

echo "==> Updating system packages"
apt update -y
apt upgrade -y

echo "==> Installing system dependencies"
apt install -y git curl build-essential ffmpeg sqlite3 chromium

echo "==> Installing Node.js 20.x"
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs

echo "==> Cloning repository (skip if already present)"
if [[ ! -d "GBM-Perceptor-NPM" ]]; then
  git clone https://github.com/hcriberion/GBM-Perceptor-NPM.git
fi

cd GBM-Perceptor-NPM

echo "==> Installing app dependencies"
npm install

echo "==> Installing Puppeteer dependencies"
pushd scripts >/dev/null
npm install --legacy-peer-deps
popd >/dev/null

echo "==> Creating self-signed SSL cert (if missing)"
if [[ ! -f server.key || ! -f server.cert ]]; then
  openssl req -x509 -newkey rsa:4096 -keyout server.key -out server.cert \
    -days 365 -nodes -subj "/CN=raspberrypi.local"
fi

echo "==> Installing PM2"
npm install -g pm2

echo "==> Starting Perceptor with PM2"
pm2 start start.js --name perceptor
pm2 save
pm2 startup

echo ""
echo "Done. Access Perceptor at https://<pi-hostname>:3000"
