require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');
const DEV_SECRETS_FILE = path.join(PROJECT_ROOT, '.dev-secrets.json');
const LEGACY_ENCRYPTION_KEY = 'perceptor-secret-key-32-chars!!';

function isProductionLike() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

let devSecretsCache = null;

function loadOrCreateDevSecrets() {
  if (devSecretsCache) {
    return devSecretsCache;
  }
  try {
    if (fs.existsSync(DEV_SECRETS_FILE)) {
      devSecretsCache = JSON.parse(fs.readFileSync(DEV_SECRETS_FILE, 'utf8'));
      return devSecretsCache;
    }
  } catch (error) {
    console.warn(`[Security] Failed to read ${path.basename(DEV_SECRETS_FILE)}: ${error.message}`);
  }

  devSecretsCache = {
    ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  };

  try {
    fs.writeFileSync(DEV_SECRETS_FILE, JSON.stringify(devSecretsCache, null, 2) + '\n', { mode: 0o600 });
    console.warn(`[Security] Created ${path.basename(DEV_SECRETS_FILE)} for local development secrets.`);
  } catch (error) {
    console.warn(`[Security] Failed to write ${path.basename(DEV_SECRETS_FILE)}: ${error.message}`);
  }

  return devSecretsCache;
}

function getRequiredEncryptionKey(context = 'application') {
  const key = String(process.env.ENCRYPTION_KEY || '').trim();
  if (key) {
    return key;
  }
  if (!isProductionLike()) {
    const devKey = String(loadOrCreateDevSecrets().ENCRYPTION_KEY || '').trim();
    if (devKey) {
      process.env.ENCRYPTION_KEY = devKey;
      console.warn(`[Security] ENCRYPTION_KEY is not set. Using ${path.basename(DEV_SECRETS_FILE)} for local development (${context}).`);
      return devKey;
    }
  }
  throw new Error(`[Security] ENCRYPTION_KEY is required for ${context}`);
}

function getSessionSecret() {
  const secret = String(process.env.SESSION_SECRET || '').trim();
  if (secret) {
    return secret;
  }
  if (isProductionLike()) {
    throw new Error('[Security] SESSION_SECRET is required in production');
  }
  const devSecret = String(loadOrCreateDevSecrets().SESSION_SECRET || '').trim();
  if (devSecret) {
    process.env.SESSION_SECRET = devSecret;
    console.warn(`[Security] SESSION_SECRET is not set. Using ${path.basename(DEV_SECRETS_FILE)} for local development.`);
    return devSecret;
  }
  throw new Error('[Security] SESSION_SECRET is required');
}

function decryptEncryptedValue(encrypted, context = 'application') {
  const keySeed = getRequiredEncryptionKey(context);
  const parts = String(encrypted || '').split(':');
  if (parts.length !== 3) {
    return String(encrypted || '');
  }
  const [ivHex, tagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');
  const key = crypto.scryptSync(keySeed, 'salt', 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

module.exports = {
  decryptEncryptedValue,
  getRequiredEncryptionKey,
  getSessionSecret,
  isProductionLike,
  LEGACY_ENCRYPTION_KEY,
};
