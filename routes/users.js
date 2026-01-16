const express = require('express');
const router = express.Router();
const db = require('../db');
const argon2 = require('argon2');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/', (req, res) => {
  // Support ?all=true for dropdowns that need all results
  if (req.query.all === 'true') {
    const users = db.prepare('SELECT id, username, email, name, picture, admin, approved, created_date, modified_date, modified_by FROM users').all();
    return res.json(users);
  }
  
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  
  // Get total count
  const totalCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  
  const users = db.prepare('SELECT id, username, email, name, picture, admin, approved, created_date, modified_date, modified_by FROM users LIMIT ? OFFSET ?').all(pageSize, offset);
  res.json({ data: users, total: totalCount });
});

router.post('/', async (req, res) => {
  const { username, password, email, name, picture, admin, approved } = req.body;
  try {
    const hashedPassword = await argon2.hash(password);
    const now = Math.floor(Date.now() / 1000);
    db.prepare('INSERT INTO users (username, password_hash, email, name, picture, admin, approved, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(username, hashedPassword, email, name, picture, admin, approved, now, now, req.session.userId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { email, name, picture, admin, approved } = req.body;
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE users SET email = ?, name = ?, picture = ?, admin = ?, approved = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(email, name, picture, admin, approved, now, req.session.userId, id);
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;