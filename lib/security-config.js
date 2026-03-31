require('dotenv').config();

const crypto = require('crypto');

function isProductionLike() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function getRequiredEncryptionKey(context = 'application') {
  const key = String(process.env.ENCRYPTION_KEY || '').trim();
  if (key) {
    return key;
  }
  throw new Error(`[Security] ENCRYPTION_KEY is required for ${context}`);
}

let devSessionSecret = null;

function getSessionSecret() {
  const secret = String(process.env.SESSION_SECRET || '').trim();
  if (secret) {
    return secret;
  }
  if (isProductionLike()) {
    throw new Error('[Security] SESSION_SECRET is required in production');
  }
  if (!devSessionSecret) {
    devSessionSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[Security] SESSION_SECRET is not set. Using an ephemeral development-only session secret.');
  }
  return devSessionSecret;
}

module.exports = {
  getRequiredEncryptionKey,
  getSessionSecret,
  isProductionLike,
};
