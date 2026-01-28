# Perceptor EC2 Deployment Guide

This guide provides step-by-step instructions for deploying Perceptor to an AWS EC2 instance.

---

## 1. EC2 Instance Setup

### Instance Configuration
- **Instance type**: t3.small or t3.medium (depends on workload)
- **OS**: Ubuntu 22.04 LTS or Amazon Linux 2023
- **Security Group**: Configure the following ports:
  - Port 22 (SSH) - For server access
  - Port 443 (HTTPS) - For web application
  - Port 80 (HTTP) - Optional, for redirect to HTTPS

### Security Group Allowlist (Recommended)
Restrict inbound HTTPS to your corporate egress IP ranges.

**AWS Console**
1. EC2 → Security Groups → select your group.
2. Inbound rules → Edit inbound rules.
3. Add rule: HTTPS (TCP 443) with Source set to your corporate CIDR(s) (e.g., `203.0.113.0/24`).
4. Remove any `0.0.0.0/0` or `::/0` rules for 443.

**AWS CLI**
```bash
aws ec2 authorize-security-group-ingress \
  --region us-east-1 \
  --group-id sg-0123456789abcdef0 \
  --protocol tcp \
  --port 443 \
  --cidr 203.0.113.0/24
```

If you already opened 443 to the world, remove it:
```bash
aws ec2 revoke-security-group-ingress \
  --region us-east-1 \
  --group-id sg-0123456789abcdef0 \
  --protocol tcp \
  --port 443 \
  --cidr 0.0.0.0/0
```

**Prototype without a domain (Amazon Linux 2023):**
- Use the EC2 public DNS and a self-signed SSL cert.
- Open only port 443 (and 22 for SSH) to your team’s IPs.
- See the script at `scripts/deploy-ec2-amzn-selfsigned.sh`.

---

## 2. Initial Server Setup

Connect to your EC2 instance via SSH and run the following commands:

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Install Node.js (v18 LTS or higher)
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# Install FFmpeg (required for Puppeteer video recording)
sudo apt install -y ffmpeg

# Install build essentials (for native Node.js modules)
sudo apt install -y build-essential

# Install Git
sudo apt install -y git

# Verify installations
node --version
npm --version
ffmpeg -version
```

---

## Raspberry Pi 5 (Pi OS 64-bit)

Use the bundled script to install dependencies, set up SSL, and run Perceptor with PM2:

```bash
sudo bash scripts/deploy-pi.sh
```

**Notes:**
- The script installs Node.js 20.x, Chromium, FFmpeg, and PM2.
- A self-signed certificate is created if `server.key`/`server.cert` are missing.
- Access the app at `https://<pi-hostname>:3000` (browser will warn for self-signed cert).

### Amazon Linux 2023 (no domain, self-signed SSL, Nginx on 443)

Use the bundled script to install dependencies, configure Nginx, and start Perceptor:

```bash
sudo bash scripts/deploy-ec2-amzn-selfsigned.sh
```

Access Perceptor using:

```
https://<ec2-public-dns>
```

---

## 3. Clone and Setup Application

```bash
# Clone the repository
git clone https://github.com/hcriberion/GBM-Perceptor-NPM.git
cd GBM-Perceptor-NPM

# Install main dependencies
npm install

# (Optional) Bootstrap the database
npm run bootstrap-db

# Note: The bootstrap script is a no-op if perceptor.db already exists.

# Install Puppeteer dependencies
cd scripts && npm install --legacy-peer-deps && cd ..

# Install Chromium dependencies (for Puppeteer headless mode)
sudo apt install -y chromium-browser
```

### Python venv (for task scripts in `python/`)

If you plan to run Python tasks, set up the venv and install requirements:

```bash
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements.txt
```

Recommended engine spawn: `scripts/python-venv-wrapper.sh`

---

## 4. Process Management with PM2

PM2 ensures your application runs continuously and restarts on crashes or server reboots.

```bash
# Install PM2 globally
sudo npm install -g pm2

# Start the application
pm2 start start.js --name perceptor

# Configure PM2 to start on system boot
pm2 startup
# Follow the command output to complete setup

# Save current PM2 process list
pm2 save

# Useful PM2 commands
pm2 status                 # Check application status
pm2 logs perceptor        # View application logs
pm2 restart perceptor     # Restart application
pm2 stop perceptor        # Stop application
pm2 delete perceptor      # Remove from PM2
```

---

## 5. Reverse Proxy with Nginx (Recommended)

Nginx serves as a reverse proxy, handling SSL/TLS and forwarding requests to your application.

**Amazon Linux 2023 note:** Nginx config files live under `/etc/nginx/conf.d/` by default (no `sites-available`/`sites-enabled`).

### Install Nginx

```bash
sudo apt install -y nginx
```

### Create Nginx Configuration

```bash
sudo nano /etc/nginx/sites-available/perceptor
```

Add the following configuration:

```nginx
server {
    listen 80;
    server_name your-domain.com;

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
    }
}
```

### Enable the Site

```bash
# Create symbolic link to enable site
sudo ln -s /etc/nginx/sites-available/perceptor /etc/nginx/sites-enabled/

# Test Nginx configuration
sudo nginx -t

# Restart Nginx
sudo systemctl restart nginx

# Enable Nginx to start on boot
sudo systemctl enable nginx
```

---

## 6. SSL Certificate with Let's Encrypt

Secure your application with a free SSL certificate from Let's Encrypt.

```bash
# Install Certbot
sudo apt install -y certbot python3-certbot-nginx

# Obtain and install SSL certificate
sudo certbot --nginx -d your-domain.com

# Certbot will automatically:
# - Obtain the certificate
# - Update Nginx configuration
# - Set up auto-renewal
```

**Test auto-renewal:**
```bash
sudo certbot renew --dry-run
```

---

## 7. Database Persistence and Backup

Perceptor uses SQLite, with the database file (`perceptor.db`) stored in the project directory.

### Backup Strategy

Create a daily backup using a cron job:

```bash
# Create backup directory
mkdir -p /home/ubuntu/perceptor-backups

# Edit crontab
crontab -e

# Add this line to create daily backups at 2 AM:
0 2 * * * cp /home/ubuntu/GBM-Perceptor-NPM/perceptor.db /home/ubuntu/perceptor-backups/perceptor-$(date +\%Y\%m\%d).db

# Optionally, add cleanup to keep only last 30 days:
0 3 * * * find /home/ubuntu/perceptor-backups -name "perceptor-*.db" -mtime +30 -delete
```

### Manual Backup

```bash
# Create a backup
cp perceptor.db perceptor-backup-$(date +%Y%m%d).db

# Restore from backup
cp perceptor-backup-20260114.db perceptor.db
pm2 restart perceptor
```

---

## 8. Environment Variables (Optional)

For sensitive configuration, create a `.env` file:

```bash
cd /path/to/GBM-Perceptor-NPM
nano .env
```

Add the following:

```bash
NODE_ENV=production
SESSION_SECRET=your-random-secret-here
```

**Generate a secure session secret:**
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 9. Security Hardening

### Configure Firewall

```bash
# Enable UFW firewall
sudo ufw allow 22        # SSH
sudo ufw allow 80        # HTTP
sudo ufw allow 443       # HTTPS
sudo ufw enable

# Check firewall status
sudo ufw status
```

### Keep System Updated

```bash
# Regular updates
sudo apt update && sudo apt upgrade -y

# Enable automatic security updates
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

### Additional Security Measures

- Change default SSH port (optional but recommended)
- Disable root SSH login
- Use SSH keys instead of passwords
- Install fail2ban to prevent brute-force attacks:
  ```bash
  sudo apt install -y fail2ban
  sudo systemctl enable fail2ban
  ```

---

## 10. Post-Deployment Checklist

### Initial Setup

1. **Access Application**: Navigate to `https://your-domain.com`
2. **Create Admin User**: 
   - Click "Sign Up"
   - Username: `admin` (automatically approved with admin privileges)
   - Set a strong password
3. **Verify Engines**: Check that default engines are initialized:
   - Cmd (Shell scripts)
   - Puppeteer (Browser automation)
   - Python (Python3 scripts)
   - Node (Node.js scripts)

### Test Functionality

1. **Create Test Job**: Create a simple job with a bash command
2. **Test Puppeteer**: 
   - Verify Chromium is installed: `chromium-browser --version`
   - Check FFmpeg: `ffmpeg -version`
   - Run a test recording job

### Monitor Application

```bash
# View logs
pm2 logs perceptor

# Check resource usage
pm2 monit

# View system resources
htop
```

---

## 11. Maintenance and Troubleshooting

### Update Application

```bash
cd /path/to/GBM-Perceptor-NPM
git pull origin main
npm install
cd scripts && npm install --legacy-peer-deps && cd ..
pm2 restart perceptor
```

### Common Issues

**Application won't start:**
```bash
pm2 logs perceptor    # Check for errors
pm2 restart perceptor # Try restarting
```

**Puppeteer videos not working:**
```bash
# Verify FFmpeg is installed
ffmpeg -version

# Check Chromium
chromium-browser --version

# Install missing Chromium dependencies
sudo apt install -y chromium-browser chromium-codecs-ffmpeg
```

**Database corruption:**
```bash
# Restore from backup
cp /home/ubuntu/perceptor-backups/perceptor-20260114.db perceptor.db
pm2 restart perceptor
```

### View Logs

```bash
# Application logs
pm2 logs perceptor

# Nginx logs
sudo tail -f /var/log/nginx/access.log
sudo tail -f /var/log/nginx/error.log

# System logs
sudo journalctl -u nginx -f
```

---

## 12. Alternative: Docker Deployment

For containerized deployment, you can create a Dockerfile and docker-compose setup. This provides:
- Isolated environment
- Easy scaling
- Simplified deployment
- Consistent environments across development and production

If you prefer Docker, request a Dockerfile configuration.

---

## Key Considerations

### Application Architecture
- **HTTPS by Default**: Perceptor uses HTTPS with a self-signed certificate. With Nginx, SSL is terminated at the reverse proxy.
- **Email Testing**: Maildev runs on ports 1025/1080, only needed for development/testing.
- **Process Management**: PM2 ensures the app restarts automatically on crashes or server reboots.

### Database
- **SQLite**: Works well for small-to-medium deployments (up to hundreds of concurrent users)
- **Scaling**: For larger deployments, consider migrating to PostgreSQL
- **Backups**: Regular backups are essential as SQLite files can be corrupted if the system crashes during writes

### Performance
- **Instance Sizing**: 
  - t3.small: Good for testing and light workloads
  - t3.medium: Recommended for production with moderate usage
  - t3.large+: For heavy workloads or many concurrent Puppeteer jobs
- **Puppeteer Resources**: Browser automation is resource-intensive; monitor CPU and memory usage

### Security
- Always use HTTPS in production
- Keep system and dependencies updated
- Use strong passwords and SSH keys
- Configure firewall rules appropriately
- Regular database backups to separate storage (S3, EBS snapshots)

---

## Support and Documentation

For more information:
- **Project README**: See `README.md` for application features and API documentation
- **Training Guide**: See `TRAINING.md` for codebase architecture
- **Puppeteer Setup**: See `PUPPETEER_ENGINE.md` for browser automation details
- **GitHub Repository**: https://github.com/hcriberion/GBM-Perceptor-NPM

---

## Quick Reference Commands

```bash
# Application Management
pm2 start start.js --name perceptor
pm2 restart perceptor
pm2 stop perceptor
pm2 logs perceptor
pm2 monit

# Nginx Management
sudo systemctl restart nginx
sudo systemctl status nginx
sudo nginx -t

# SSL Certificate Renewal
sudo certbot renew

# Database Backup
cp perceptor.db perceptor-backup-$(date +%Y%m%d).db

# Update Application
git pull origin main && npm install && pm2 restart perceptor

# Check Application Health
curl -I https://your-domain.com
```
