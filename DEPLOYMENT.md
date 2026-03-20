# Versa Deployment Guide

This project runs its own HTTPS Express server on port `3000`. A reverse proxy such as Nginx is optional.

## Local or VM Setup

### 1. Install dependencies

```bash
npm install
cd scripts && npm install && cd ..
```

Optional Python setup:

```bash
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements.txt
```

### 2. Provide TLS files

The app expects these files in the project root:

- `server.key`
- `server.cert`

Without them, `server.js` will fail on startup.

### 3. Start the app

```bash
npm start
```

Behavior:
- `start.js` always starts the app
- if `.env` contains `SMTP_HOST=localhost`, `start.js` also launches MailDev on:
  - SMTP `1025`
  - Web UI `1080`

### 4. Open the app

```text
https://<host>:3000
```

## Nginx Reverse Proxy

Use Nginx when you want TLS on `443` and a cleaner public endpoint.

Typical proxy target:

```nginx
location / {
    proxy_pass https://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

WebSockets are used by the app for connected-user tracking, so the upgrade headers matter.

## Included Helper Scripts

- `scripts/deploy-pi.sh`
  - Raspberry Pi setup helper
- `scripts/deploy-ec2-amzn-selfsigned.sh`
  - Amazon Linux 2023 setup with self-signed TLS and Nginx
- `tools/install_nginx.sh`
  - macOS internal install helper for Nginx + mkcert

## Required Runtime Notes

### Puppeteer

For Puppeteer flows:
- install `scripts/` dependencies
- install FFmpeg
- ensure Chromium/Puppeteer can launch in the target environment

### Python

Recommended engine spawn for Python tasks:

```text
scripts/python-venv-wrapper.sh
```

### Logs and Generated Files

At runtime the app writes to:
- `logs/`
- `logs/tmp/`

Make sure the deployment user can write there.

## PM2 Example

```bash
pm2 start start.js --name perceptor
pm2 save
```

## Sanity Checks

- App responds at `https://<host>:3000`
- `scripts/` dependencies are installed if Puppeteer is used
- `server.key` and `server.cert` exist
- `logs/` is writable
- `.env` contains valid SMTP settings if email delivery is required
