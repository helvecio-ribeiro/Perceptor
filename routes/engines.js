const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/', (req, res) => {
  // Support ?all=true for dropdowns that need all results
  if (req.query.all === 'true') {
    const engines = db.prepare('SELECT id, name, description, spawn, created_date, modified_date, modified_by FROM engines').all();
    return res.json(engines);
  }
  
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  
  // Get total count
  const totalCount = db.prepare('SELECT COUNT(*) as count FROM engines').get().count;
  
  const engines = db.prepare('SELECT id, name, description, spawn, created_date, modified_date, modified_by FROM engines LIMIT ? OFFSET ?').all(pageSize, offset);
  res.json({ data: engines, total: totalCount });
});

router.post('/', (req, res) => {
  const { name, description, spawn } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const stmt = db.prepare('INSERT INTO engines (name, description, spawn, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?)');
  const result = stmt.run(name, description, spawn, now, now, req.session.userId);
  res.json({ id: result.lastInsertRowid });
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { name, description, spawn } = req.body;
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE engines SET name = ?, description = ?, spawn = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(name, description, spawn, now, req.session.userId, id);
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM engines WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;