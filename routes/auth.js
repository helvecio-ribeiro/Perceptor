const express = require('express');
const router = express.Router();
const argon2 = require('argon2');
const crypto = require('crypto');
const db = require('../db');
const { requireAuth } = require('./access-control');
const { createRateLimitMiddleware } = require('../lib/simple-rate-limit');

const { publicKey: passwordChangePublicKey, privateKey: passwordChangePrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: {
    type: 'spki',
    format: 'pem'
  },
  privateKeyEncoding: {
    type: 'pkcs8',
    format: 'pem'
  }
});

function decryptPasswordPayload(value) {
  if (!value) return '';
  const decrypted = crypto.privateDecrypt(
    {
      key: passwordChangePrivateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256'
    },
    Buffer.from(value, 'base64')
  );
  return decrypted.toString('utf8');
}

router.get('/password-key', (req, res) => {
  res.json({ publicKey: passwordChangePublicKey });
});

const loginRateLimit = createRateLimitMiddleware({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'auth-login',
  keyFn: (req) => `${req.ip}:${String(req.body?.username || '').toLowerCase()}`,
  message: 'Too many login attempts',
});

const signupRateLimit = createRateLimitMiddleware({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyPrefix: 'auth-signup',
  keyFn: (req) => `${req.ip}:${String(req.body?.username || '').toLowerCase()}`,
  message: 'Too many signup attempts',
});

const changePasswordRateLimit = createRateLimitMiddleware({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyPrefix: 'auth-change-password',
  keyFn: (req) => `${req.ip}:${String(req.body?.username || '').toLowerCase()}`,
  message: 'Too many password change attempts',
});

router.post('/signup', signupRateLimit, async (req, res) => {
  const { username, password, email } = req.body;
  try {
    const hash = await argon2.hash(password);
    const now = Math.floor(Date.now() / 1000);
    const stmt = db.prepare('INSERT INTO users (username, password_hash, email, created_date, modified_date) VALUES (?, ?, ?, ?, ?)');
    const result = stmt.run(username, hash, email, now, now);
    const userId = result.lastInsertRowid;
    
    // Set created_by and modified_by to self for self-signup
    db.prepare('UPDATE users SET modified_by = ?, created_by = ? WHERE id = ?').run(userId, userId, userId);
    
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'Username already exists' });
  }
});

router.post('/login', loginRateLimit, async (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(username);
  if (user && await argon2.verify(user.password_hash, password)) {
    if (user.approved !== 1) {
      return res.status(403).json({ error: 'Account not approved' });
    }
    req.session.userId = user.id;
    res.json({ success: true });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare(`
    SELECT id, username, email, name, picture, admin, approved
    FROM users
    WHERE id = ?
  `).get(req.session.userId);

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json(user);
});

router.post('/change-password', changePasswordRateLimit, async (req, res) => {
  const { username, current_password, new_password, confirm_password } = req.body || {};

  if (!username || !current_password || !new_password || !confirm_password) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  let currentPassword;
  let newPassword;
  let confirmPassword;

  try {
    currentPassword = decryptPasswordPayload(current_password);
    newPassword = decryptPasswordPayload(new_password);
    confirmPassword = decryptPasswordPayload(confirm_password);
  } catch (error) {
    return res.status(400).json({ error: 'Invalid encrypted payload' });
  }

  if (!newPassword || !confirmPassword) {
    return res.status(400).json({ error: 'New password is required' });
  }

  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'New passwords do not match' });
  }

  const user = db.prepare('SELECT id, password_hash FROM users WHERE LOWER(username) = LOWER(?)').get(username);
  if (!user || !(await argon2.verify(user.password_hash, currentPassword))) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }

  const now = Math.floor(Date.now() / 1000);
  const newHash = await argon2.hash(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, modified_date = ?, modified_by = ? WHERE id = ?')
    .run(newHash, now, user.id, user.id);

  if (req.session) {
    req.session.destroy(() => {});
  }

  res.json({ success: true });
});

module.exports = router;
