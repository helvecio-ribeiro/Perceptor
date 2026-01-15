#!/bin/bash

################################################################################
# Perceptor Deployment Script for EC2 Ubuntu
# 
# This script automates the deployment of Perceptor on a fresh Ubuntu EC2 instance
# 
# Usage: 
#   wget https://raw.githubusercontent.com/hcriberion/GBM-Perceptor-NPM/main/deploy.sh
#   chmod +x deploy.sh
#   sudo ./deploy.sh
#
# Requirements:
#   - Fresh Ubuntu 22.04 LTS EC2 instance
#   - Run as root or with sudo
#   - Domain name pointed to EC2 instance (for SSL)
################################################################################

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Logging functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    log_error "Please run this script as root or with sudo"
    exit 1
fi

# Welcome message
clear
echo "=========================================="
echo "  Perceptor EC2 Deployment Script"
echo "=========================================="
echo ""

# Get user inputs
read -p "Enter your domain name (e.g., perceptor.example.com): " DOMAIN_NAME
read -p "Enter your email for SSL certificate: " EMAIL
read -p "Install and configure Nginx + SSL? (y/n): " SETUP_NGINX
read -p "Setup daily database backups? (y/n): " SETUP_BACKUPS

APP_DIR="/home/ubuntu/perceptor"
BACKUP_DIR="/home/ubuntu/perceptor-backups"

echo ""
log_info "Starting deployment..."
echo ""

################################################################################
# 1. System Update
################################################################################
log_info "Updating system packages..."
apt update -y && apt upgrade -y
log_success "System updated"

################################################################################
# 2. Install Required Software
################################################################################
log_info "Installing required software..."

# Node.js 18 LTS
log_info "Installing Node.js 18..."
curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
apt install -y nodejs
log_success "Node.js $(node --version) installed"

# FFmpeg
log_info "Installing FFmpeg..."
apt install -y ffmpeg
log_success "FFmpeg installed"

# Build essentials
log_info "Installing build essentials..."
apt install -y build-essential
log_success "Build essentials installed"

# Git
log_info "Installing Git..."
apt install -y git
log_success "Git installed"

# Chromium and dependencies
log_info "Installing Chromium for Puppeteer..."
apt install -y chromium-browser chromium-codecs-ffmpeg
log_success "Chromium installed"

################################################################################
# 3. Clone Application
################################################################################
log_info "Cloning Perceptor repository..."
if [ -d "$APP_DIR" ]; then
    log_warning "Directory $APP_DIR already exists. Removing..."
    rm -rf "$APP_DIR"
fi

cd /home/ubuntu
git clone https://github.com/hcriberion/GBM-Perceptor-NPM.git perceptor
cd "$APP_DIR"
chown -R ubuntu:ubuntu "$APP_DIR"
log_success "Repository cloned to $APP_DIR"

################################################################################
# 4. Install Dependencies
################################################################################
log_info "Installing Node.js dependencies..."
sudo -u ubuntu npm install
log_success "Main dependencies installed"

log_info "Installing Puppeteer dependencies..."
cd "$APP_DIR/scripts"
sudo -u ubuntu npm install --legacy-peer-deps
cd "$APP_DIR"
log_success "Puppeteer dependencies installed"

################################################################################
# 5. Setup PM2
################################################################################
log_info "Installing and configuring PM2..."
npm install -g pm2

# Start application with PM2 as ubuntu user
sudo -u ubuntu pm2 start start.js --name perceptor
log_success "Application started with PM2"

# Setup PM2 startup
sudo -u ubuntu pm2 startup systemd -u ubuntu --hp /home/ubuntu
sudo -u ubuntu pm2 save
log_success "PM2 configured to start on boot"

################################################################################
# 6. Setup Nginx (Optional)
################################################################################
if [ "$SETUP_NGINX" = "y" ] || [ "$SETUP_NGINX" = "Y" ]; then
    log_info "Installing and configuring Nginx..."
    apt install -y nginx

    # Create Nginx configuration
    cat > /etc/nginx/sites-available/perceptor <<EOF
server {
    listen 80;
    server_name $DOMAIN_NAME;

    location / {
        proxy_pass https://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_cache_bypass \$http_upgrade;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

    # Enable site
    ln -sf /etc/nginx/sites-available/perceptor /etc/nginx/sites-enabled/
    rm -f /etc/nginx/sites-enabled/default
    
    # Test configuration
    nginx -t
    systemctl restart nginx
    systemctl enable nginx
    log_success "Nginx configured and started"

    # Setup SSL with Let's Encrypt
    log_info "Installing Certbot for SSL..."
    apt install -y certbot python3-certbot-nginx
    
    log_info "Obtaining SSL certificate..."
    certbot --nginx -d "$DOMAIN_NAME" --non-interactive --agree-tos -m "$EMAIL" --redirect
    log_success "SSL certificate installed"
else
    log_warning "Skipping Nginx/SSL setup"
fi

################################################################################
# 7. Setup Firewall
################################################################################
log_info "Configuring firewall..."
ufw allow 22   # SSH
ufw allow 80   # HTTP
ufw allow 443  # HTTPS
ufw --force enable
log_success "Firewall configured"

################################################################################
# 8. Setup Database Backups (Optional)
################################################################################
if [ "$SETUP_BACKUPS" = "y" ] || [ "$SETUP_BACKUPS" = "Y" ]; then
    log_info "Setting up database backups..."
    
    # Create backup directory
    mkdir -p "$BACKUP_DIR"
    chown ubuntu:ubuntu "$BACKUP_DIR"
    
    # Create backup script
    cat > /usr/local/bin/backup-perceptor.sh <<'EOF'
#!/bin/bash
BACKUP_DIR="/home/ubuntu/perceptor-backups"
DB_FILE="/home/ubuntu/perceptor/perceptor.db"
TIMESTAMP=$(date +%Y%m%d)
cp "$DB_FILE" "$BACKUP_DIR/perceptor-$TIMESTAMP.db"
# Keep only last 30 days
find "$BACKUP_DIR" -name "perceptor-*.db" -mtime +30 -delete
EOF
    
    chmod +x /usr/local/bin/backup-perceptor.sh
    
    # Add to crontab for ubuntu user
    (sudo -u ubuntu crontab -l 2>/dev/null; echo "0 2 * * * /usr/local/bin/backup-perceptor.sh") | sudo -u ubuntu crontab -
    
    log_success "Daily backups configured (2 AM, keeps 30 days)"
else
    log_warning "Skipping backup setup"
fi

################################################################################
# 9. Install fail2ban for security
################################################################################
log_info "Installing fail2ban..."
apt install -y fail2ban
systemctl enable fail2ban
systemctl start fail2ban
log_success "fail2ban installed and started"

################################################################################
# 10. Final Steps
################################################################################
log_info "Running final checks..."

# Check PM2 status
PM2_STATUS=$(sudo -u ubuntu pm2 list | grep perceptor | grep online)
if [ -n "$PM2_STATUS" ]; then
    log_success "Application is running"
else
    log_error "Application may not be running. Check with: pm2 list"
fi

# Display summary
echo ""
echo "=========================================="
echo "  Deployment Complete!"
echo "=========================================="
echo ""
log_success "Perceptor has been deployed successfully!"
echo ""
echo "Application Details:"
echo "  - Install Directory: $APP_DIR"
echo "  - Process Manager: PM2"
echo "  - Status: $(sudo -u ubuntu pm2 list | grep perceptor | awk '{print $10}')"
echo ""

if [ "$SETUP_NGINX" = "y" ] || [ "$SETUP_NGINX" = "Y" ]; then
    echo "Access your application:"
    echo "  - URL: https://$DOMAIN_NAME"
    echo "  - SSL: Enabled (Let's Encrypt)"
else
    echo "Access your application:"
    echo "  - URL: https://$(curl -s ifconfig.me):3000"
    echo "  - Note: Using self-signed certificate"
fi

echo ""
echo "Next Steps:"
echo "  1. Visit your application URL"
echo "  2. Sign up with username 'admin' (auto-approved)"
echo "  3. Verify engines are initialized (Cmd, Puppeteer, Python, Node)"
echo "  4. Create your first job!"
echo ""
echo "Useful Commands:"
echo "  - View logs:      pm2 logs perceptor"
echo "  - Restart app:    pm2 restart perceptor"
echo "  - Stop app:       pm2 stop perceptor"
echo "  - Update app:     cd $APP_DIR && git pull && npm install && pm2 restart perceptor"
if [ "$SETUP_BACKUPS" = "y" ] || [ "$SETUP_BACKUPS" = "Y" ]; then
    echo "  - Manual backup:  /usr/local/bin/backup-perceptor.sh"
fi
echo ""
echo "=========================================="
