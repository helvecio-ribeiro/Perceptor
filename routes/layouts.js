const express = require('express');
const router = express.Router();
const db = require('../db');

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
router.use(requireAdmin);

router.get('/', (req, res) => {
  // Support ?all=true for dropdowns
  if (req.query.all === 'true') {
    const layouts = db.prepare('SELECT id, name, description, table_name, column_config, created_date, modified_date, modified_by FROM layouts ORDER BY created_date DESC').all();
    return res.json(layouts);
  }
  
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  
  const totalCount = db.prepare('SELECT COUNT(*) as count FROM layouts').get().count;
  const layouts = db.prepare('SELECT id, name, description, table_name, column_config, created_date, modified_date, modified_by FROM layouts ORDER BY created_date DESC LIMIT ? OFFSET ?').all(pageSize, offset);
  
  res.json({ data: layouts, total: totalCount });
});

router.post('/', (req, res) => {
  const { name, description, table_name, column_config } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  try {
    const stmt = db.prepare('INSERT INTO layouts (name, description, table_name, column_config, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const result = stmt.run(name, description, table_name, column_config, now, now, req.session.userId);
    res.json({ id: result.lastInsertRowid, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { name, description } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  try {
    db.prepare('UPDATE layouts SET name = ?, description = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(name, description, now, req.session.userId, id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  
  try {
    // Get layout info
    const layout = db.prepare('SELECT table_name FROM layouts WHERE id = ?').get(id);
    
    if (!layout) {
      return res.status(404).json({ error: 'Layout not found' });
    }
    
    // Drop the dynamic table
    db.prepare(`DROP TABLE IF EXISTS ${layout.table_name}`).run();
    
    // Delete the layout record
    db.prepare('DELETE FROM layouts WHERE id = ?').run(id);
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
