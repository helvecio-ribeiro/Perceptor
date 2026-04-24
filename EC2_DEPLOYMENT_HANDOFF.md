# Versa EC2 Deployment Handoff

This document is the current deployment handoff for running Versa on a single EC2 instance.

It is written so work can resume later without reconstructing assumptions from code.

## Current Deployment Decision

Deploy Versa as:

1. one EC2 instance
2. one active Versa application process
3. one reverse proxy in front of it
4. one persistent disk holding the database and local assets

Do not deploy multiple active Versa app nodes yet.

Reasons:

- SQLite is the primary database
- the scheduler uses an in-process run queue
- WebSocket connection tracking is in-process
- scheduler ownership is designed around one active server process

## Recommended Baseline

- OS: Ubuntu 22.04 LTS or 24.04 LTS
- Instance size:
  - `t3.large` recommended if Puppeteer will be used regularly
  - `t3.medium` only for light usage
- Storage:
  - EBS-backed root volume or a dedicated attached EBS volume
- Public entry:
  - Nginx on `443`
- Versa app:
  - systemd-managed service
- DNS:
  - one hostname pointed at the instance

## Versa Runtime Characteristics That Matter In Production

Versa is not just a CRUD web app. Production planning must account for:

- SQLite database file: `perceptor.db`
- local writable folders:
  - `logs/`
  - `logs/tmp/run_<RUN_ID>/`
  - `etc/`
  - `prompts/`
  - `ui_flows/`
  - `ui_flow_templates/`
- optional Puppeteer runtime
- optional FFmpeg usage
- optional Python scripts and virtual environment
- in-process job scheduler and run queue

## Required Production Secrets

These must be provided explicitly in production:

- `ENCRYPTION_KEY`
- `SESSION_SECRET`

Do not rely on:

- `.dev-secrets.json`

That file is only for local development.

## Recommended Filesystem Layout

Suggested app root:

```text
/opt/versa
```

Suggested ownership:

- user: `versa`
- group: `versa`

Important persistent paths under the app root:

- `/opt/versa/perceptor.db`
- `/opt/versa/logs/`
- `/opt/versa/etc/`
- `/opt/versa/prompts/`
- `/opt/versa/ui_flows/`
- `/opt/versa/ui_flow_templates/`

## Network / Exposure Model

Expose publicly:

- `80`
- `443`

Restrict:

- `22` to your IP or VPN

Do not expose publicly:

- `3000`

The Versa Node process should only be reachable through Nginx.

## Reverse Proxy Decision

Current app behavior:

- `server.js` starts an HTTPS server directly on port `3000`

Recommended first deployment approach:

- keep Versa as-is
- run Nginx in front of it
- proxy to `https://127.0.0.1:3000`

This avoids application refactoring during the first deployment.

Longer-term simplification:

- make Versa serve plain HTTP internally
- terminate TLS only at Nginx

That is cleaner, but not required for the first EC2 rollout.

## EC2 Provisioning Checklist

### 1. Launch the instance

- choose Ubuntu LTS
- attach enough storage for:
  - SQLite DB growth
  - logs
  - replay videos
  - screenshots
  - uploaded/generated working files

### 2. Create service user

Example:

```bash
sudo useradd --system --create-home --shell /bin/bash versa
```

### 3. Install OS packages

Minimum:

```bash
sudo apt update
sudo apt install -y \
  git \
  curl \
  nginx \
  ffmpeg \
  python3 \
  python3-venv \
  build-essential
```

Additional Chromium/Puppeteer libraries may be required depending on the environment.

### 4. Install Node

Use Node 20 or newer.

Recommended:

- NodeSource package
- or `nvm` if you strongly prefer it for the service user

### 5. Clone the repo

Example:

```bash
sudo mkdir -p /opt/versa
sudo chown versa:versa /opt/versa
sudo -u versa git clone <repo-url> /opt/versa
```

### 6. Install app dependencies

As the `versa` user:

```bash
cd /opt/versa
npm install
cd scripts && npm install && cd ..
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements.txt
```

## Environment File

Suggested path:

```text
/opt/versa/.env
```

Minimum production entries:

```dotenv
NODE_ENV=production
ENCRYPTION_KEY=replace-with-real-secret
SESSION_SECRET=replace-with-real-secret
```

Add as needed:

- SMTP settings
- AWS settings
- OpenAI / external API settings
- any service-specific secrets already used by jobs

## TLS / Certificates

Current application expectation:

- `server.key`
- `server.cert`

Both are expected in the project root by `server.js`.

For the first deployment, decide one of:

### Option A: internal self-managed cert files

Place these in:

- `/opt/versa/server.key`
- `/opt/versa/server.cert`

Then Nginx proxies to Versa over internal HTTPS.

### Option B: refactor later to internal HTTP

Not part of this handoff yet.

## systemd Service

Create:

```text
/etc/systemd/system/versa.service
```

Suggested unit:

```ini
[Unit]
Description=Versa
After=network.target

[Service]
Type=simple
User=versa
Group=versa
WorkingDirectory=/opt/versa
EnvironmentFile=/opt/versa/.env
ExecStart=/usr/bin/node /opt/versa/start.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable versa
sudo systemctl start versa
sudo systemctl status versa
```

## Nginx Reverse Proxy

Suggested server block skeleton:

```nginx
server {
    listen 80;
    server_name your-domain.example;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.example;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass https://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

WebSocket upgrade headers matter because Versa uses a WebSocket server for connected-user tracking.

## Backups

At minimum, back up:

- `perceptor.db`
- `etc/`
- `prompts/`
- `ui_flows/`
- `ui_flow_templates/`

Recommended first backup strategy:

- regular EBS snapshots

Better strategy later:

- app-aware backup of DB and assets to S3

## Production Validation Checklist

After first deploy, verify:

### Application

- app responds through the public hostname
- login works
- authenticated navigation works
- scheduler starts automatically
- a manual run executes
- logs are written
- child runs created by `Run Job` execute correctly

### File behavior

- `logs/` is writable
- per-run temp directories are created
- CSV export from a layout downloads correctly
- `etc/` remains accessible through `{ETC_DIR}`

### Browser automation

- Puppeteer flows can launch Chromium
- screenshots are produced on failure
- replay videos are written if expected
- `Click Image` works if templates are used

### Python

- `python/.venv` exists
- Python tasks execute successfully
- required packages import correctly

### Security / operations

- `3000` is not publicly exposed
- `ENCRYPTION_KEY` is set
- `SESSION_SECRET` is set
- Nginx proxy works over TLS
- service restarts automatically

## Known Architectural Limits For This Deployment

These are current limits, not deployment mistakes:

1. single active app node only
2. SQLite is local state
3. scheduler queue is in-process
4. WebSocket presence tracking is in-process
5. horizontal scaling is not ready yet

## Open Decisions Before Final Production Rollout

These still need explicit choices:

### 1. Public TLS model

Decide whether to:

- keep internal HTTPS on Versa and proxy to it
- or refactor Versa to internal HTTP only

### 2. Mail delivery

Decide:

- real SMTP provider
- sender address
- notification behavior in production

### 3. Backup policy

Define:

- frequency
- retention
- restore test process

### 4. Monitoring

Current app has:

- app logs
- run logs

But production should also decide:

- host monitoring
- disk alerts
- memory alerts
- process restart alerting

## Resume-From-Here Checklist

If deployment work stops, resume in this order:

1. provision EC2 instance
2. install OS/runtime dependencies
3. clone repo into `/opt/versa`
4. install Node and Python dependencies
5. create production `.env`
6. place `server.key` and `server.cert`
7. create and enable `versa.service`
8. configure Nginx
9. restrict security groups
10. run smoke tests
11. switch DNS

## Related Files

- [`DEPLOYMENT.md`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/DEPLOYMENT.md)
- [`server.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/server.js)
- [`scheduler.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scheduler.js)
- [`db.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/db.js)
- [`scripts/deploy-ec2-amzn-selfsigned.sh`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scripts/deploy-ec2-amzn-selfsigned.sh)
