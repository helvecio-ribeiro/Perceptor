const express = require('express');
const router = express.Router();
const argon2 = require('argon2');
const db = require('../db');

router.post('/signup', async (req, res) => {
  const { username, password } = req.body;
  try {
    const hash = await argon2.hash(password);
    const stmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
    stmt.run(username, hash);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'Username already exists' });
  }
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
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