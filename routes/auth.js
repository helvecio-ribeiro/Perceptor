const express = require('express');
const router = express.Router();
const argon2 = require('argon2');
const db = require('../db');

router.post('/signup', async (req, res) => {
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

router.post('/login', async (req, res) => {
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

module.exports = router;