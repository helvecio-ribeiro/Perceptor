#!/usr/bin/env node

// Test SMTP email sending
require('dotenv').config();
const { sendRunCompletionEmail } = require('./emailer');

console.log('Testing email configuration...');
console.log('Environment variables:');
console.log('  SMTP_HOST:', process.env.SMTP_HOST || 'not set');
console.log('  SMTP_PORT:', process.env.SMTP_PORT || 'not set');
console.log('  BASE_URL:', process.env.BASE_URL || 'not set');

// Test email
const testEmail = 'test@example.com'; // Change this to your email
console.log('\nSending test email to:', testEmail);

sendRunCompletionEmail(999, 'Test Job', 'finished', testEmail)
  .then(() => {
    console.log('\nTest completed. Check:');
    console.log('  - Console logs above for any errors');
    console.log('  - MailDev web UI at http://localhost:1080');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nTest failed:', err);
    process.exit(1);
  });
