const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

// Load environment variables from .env file if it exists
require('dotenv').config();

// SMTP configuration - can be moved to environment variables or config file
const SMTP_CONFIG = {
  host: process.env.SMTP_HOST || 'localhost',
  port: process.env.SMTP_PORT || 25,
  secure: false, // true for 465, false for other ports
  // Uncomment if authentication is required:
  // auth: {
  //   user: process.env.SMTP_USER,
  //   pass: process.env.SMTP_PASS
  // }
};

// Add authentication if credentials are provided
if (process.env.SMTP_USER && process.env.SMTP_PASS) {
  SMTP_CONFIG.auth = {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  };
}

const FROM_EMAIL = 'no-reply@gbm.com.mx';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// Log SMTP configuration on startup
console.log('[Email] SMTP Configuration:', {
  host: SMTP_CONFIG.host,
  port: SMTP_CONFIG.port,
  secure: SMTP_CONFIG.secure,
  hasAuth: !!SMTP_CONFIG.auth,
  baseUrl: BASE_URL
});

// Create reusable transporter
let transporter;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport(SMTP_CONFIG);
  }
  return transporter;
}

/**
 * Send run completion email to job owner
 * @param {number} runId - The run ID
 * @param {string} jobName - The job name
 * @param {string} status - The run status (finished, error, aborted)
 * @param {string} ownerEmail - The job owner's email
 * @param {string} additionalRecipients - Semicolon-separated email list
 */
async function sendRunCompletionEmail(runId, jobName, status, ownerEmail, additionalRecipients = '') {
  if (!ownerEmail) {
    console.log(`[Email] No email address for run #${runId}, skipping notification`);
    return;
  }
  
  const ccList = additionalRecipients
    .split(';')
    .map(entry => entry.trim())
    .filter(Boolean);
  const ccDisplay = ccList.length > 0 ? ` (cc: ${ccList.join(', ')})` : '';

  console.log(`[Email] Attempting to send ${status} notification for run #${runId} to ${ownerEmail}${ccDisplay}`);
  
  try {
    // Read the run log file
    const logPath = path.join(__dirname, 'logs', `run_${runId}.log`);
    let logContent = '';
    
    if (fs.existsSync(logPath)) {
      logContent = fs.readFileSync(logPath, 'utf8');
    } else {
      logContent = 'No log file found.';
    }
    
    // Determine status description
    let statusText = status.toUpperCase();
    let statusColor = '#666';
    if (status === 'finished') {
      statusColor = '#28a745';
    } else if (status === 'error') {
      statusColor = '#dc3545';
    } else if (status === 'aborted') {
      statusColor = '#ffc107';
    }
    
    // Create email subject
    const subject = `[Perceptor] Run #${runId} - ${jobName} - ${statusText}`;
    
    // Create email body (HTML)
    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .header { background-color: ${statusColor}; color: white; padding: 20px; border-radius: 5px; }
    .content { padding: 20px; }
    .log-box { background-color: #f4f4f4; border: 1px solid #ddd; padding: 15px; margin-top: 20px; border-radius: 5px; font-family: monospace; white-space: pre-wrap; font-size: 12px; overflow-x: auto; }
    .button { display: inline-block; background-color: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; margin-top: 15px; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #666; }
  </style>
</head>
<body>
  <div class="header">
    <h2>Run Completed: ${statusText}</h2>
  </div>
  <div class="content">
    <p><strong>Job:</strong> ${jobName}</p>
    <p><strong>Run ID:</strong> #${runId}</p>
    <p><strong>Status:</strong> ${statusText}</p>
    
    <p>
      <a href="${BASE_URL}/#runs" class="button">View Run Details (Login Required)</a>
    </p>
    
    <h3>Run Log:</h3>
    <div class="log-box">${escapeHtml(logContent)}</div>
  </div>
  <div class="footer">
    <p>This is an automated message from GBM Perceptor. Please do not reply to this email.</p>
  </div>
</body>
</html>
    `;
    
    // Plain text version
    const textBody = `
Run Completed: ${statusText}

Job: ${jobName}
Run ID: #${runId}
Status: ${statusText}

View run details at: ${BASE_URL}/#runs (Login required)

Run Log:
${logContent}

---
This is an automated message from GBM Perceptor.
    `;
    
    // Send email
    const mailOptions = {
      from: FROM_EMAIL,
      to: ownerEmail,
      cc: ccList.length > 0 ? ccList : undefined,
      subject: subject,
      text: textBody,
      html: htmlBody
    };
    
    const info = await getTransporter().sendMail(mailOptions);
    console.log(`[Email] Sent run completion notification to ${ownerEmail} for run #${runId}. Message ID: ${info.messageId}`);
    
  } catch (error) {
    // Handle connection errors gracefully (SMTP server not available)
    if (error.code === 'ESOCKET' || error.code === 'ECONNREFUSED') {
      console.log(`[Email] SMTP server not available (${SMTP_CONFIG.host}:${SMTP_CONFIG.port}). Email notification skipped for run #${runId}.`);
      console.log(`[Email] To enable emails, configure SMTP settings in .env file or install a local SMTP server.`);
    } else {
      console.error(`[Email] Failed to send notification for run #${runId}:`, error.message);
    }
  }
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

module.exports = {
  sendRunCompletionEmail
};
