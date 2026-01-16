const express = require('express');
const router = express.Router();
const db = require('../db');
const crypto = require('crypto');

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'perceptor-secret-key-32-chars!!';
const ALGORITHM = 'aes-256-gcm';

function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();
  return iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted;
}

function decrypt(text) {
  try {
    const parts = text.split(':');
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedText = parts[2];
    const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    return '[Decryption Failed]';
  }
}

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

function requireAdmin(req, res, next) {
  const user = db.prepare('SELECT admin FROM users WHERE id = ?').get(req.session.userId);
  if (user && user.admin) next();
  else res.status(403).json({ error: 'Admin access required' });
}

router.use(requireAuth);

// Public settings endpoint - accessible to all authenticated users
// Only allows reading specific non-sensitive settings
const PUBLIC_SETTINGS = ['GRID_PAGE_SIZE'];

router.get('/public/:key', (req, res) => {
  const { key } = req.params;
  
  // Only allow access to whitelisted public settings
  if (!PUBLIC_SETTINGS.includes(key)) {
    return res.status(403).json({ error: 'Setting not publicly accessible' });
  }
  
  const setting = db.prepare('SELECT id, key, value, created_date, modified_date FROM settings WHERE key = ?').get(key);
  
  if (!setting) {
    return res.status(404).json({ error: 'Setting not found' });
  }
  
  res.json({
    ...setting,
    value: decrypt(setting.value)
  });
});

router.use(requireAdmin);

router.get('/', (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  
  // Get total count
  const totalCount = db.prepare('SELECT COUNT(*) as count FROM settings').get().count;
  
  const settings = db.prepare('SELECT id, key, value, created_date, modified_date, modified_by FROM settings LIMIT ? OFFSET ?').all(pageSize, offset);
  const decryptedSettings = settings.map(s => ({
    ...s,
    value: decrypt(s.value)
  }));
  res.json({ data: decryptedSettings, total: totalCount });
});

router.post('/', (req, res) => {
  const { key, value } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const encryptedValue = encrypt(value);
  const stmt = db.prepare('INSERT INTO settings (key, value, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?)');
  const result = stmt.run(key, encryptedValue, now, now, req.session.userId);
  res.json({ id: result.lastInsertRowid });
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { key, value } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const encryptedValue = encrypt(value);
  db.prepare('UPDATE settings SET key = ?, value = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(key, encryptedValue, now, req.session.userId, id);
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM settings WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;