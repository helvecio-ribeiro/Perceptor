#!/usr/bin/env node

// Conditional startup script for Perceptor
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Read .env file if it exists
let smtpHost = 'localhost'; // default
const envPath = path.join(__dirname, '.env');

if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  const match = envContent.match(/^SMTP_HOST=(.*)$/m);
  if (match) {
    smtpHost = match[1].trim();
  }
}

console.log(`[Startup] SMTP_HOST: ${smtpHost}`);

const processes = [];

// Always start the main server
console.log('[Startup] Starting Perceptor server...');
const server = spawn('node', ['server.js'], {
  stdio: 'inherit',
  cwd: __dirname
});
processes.push(server);

// Start maildev only if SMTP_HOST is localhost
if (smtpHost === 'localhost') {
  console.log('[Startup] Starting MailDev SMTP server (dev mode)...');
  const maildev = spawn('npx', ['maildev', '--smtp', '1025', '--web', '1080', '--hide-extensions', 'STARTTLS'], {
    stdio: 'inherit',
    cwd: __dirname
  });
  processes.push(maildev);
} else {
  console.log(`[Startup] Using production SMTP server: ${smtpHost}`);
  console.log('[Startup] MailDev not started (production mode)');
}

// Handle shutdown
const shutdown = () => {
  console.log('\n[Startup] Shutting down...');
  processes.forEach(proc => proc.kill());
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Handle process exits
processes.forEach(proc => {
  proc.on('exit', (code) => {
    console.log(`[Startup] Process exited with code ${code}`);
    shutdown();
  });
});
