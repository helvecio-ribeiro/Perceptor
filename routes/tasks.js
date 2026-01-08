const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/tasks', (req, res) => {
  const tasks = db.prepare('SELECT id, name, config, created_date, modified_date, modified_by FROM tasks WHERE user_id = ?').all(req.session.userId);
  res.json(tasks);
});

router.post('/tasks', (req, res) => {
  const { name, config } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const stmt = db.prepare('INSERT INTO tasks (user_id, name, config, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?)');
  const result = stmt.run(req.session.userId, name, JSON.stringify(config), now, now, req.session.userId);
  res.json({ id: result.lastInsertRowid });
});

router.put('/tasks/:id', (req, res) => {
  const { id } = req.params;
  const { name, config } = req.body;
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, req.session.userId);
  if (!task) return res.status(403).json({ error: 'Task not found' });
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE tasks SET name = ?, config = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(name, JSON.stringify(config), now, req.session.userId, id);
  res.json({ success: true });
});

router.delete('/tasks/:id', (req, res) => {
  const { id } = req.params;
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, req.session.userId);
  if (!task) return res.status(403).json({ error: 'Task not found' });
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;