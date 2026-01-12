const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/', (req, res) => {
  const runs = db.prepare(`
    SELECT 
      runs.id,
      runs.job_id,
      runs.start_datetime,
      runs.end_datetime,
      runs.last_task_id,
      runs.status,
      runs.result,
      runs.scheduled_time,
      jobs.name as job_name,
      tasks.name as last_task_name
    FROM runs
    JOIN jobs ON runs.job_id = jobs.id
    LEFT JOIN tasks ON runs.last_task_id = tasks.id
    WHERE jobs.user_id = ?
    ORDER BY runs.created_date DESC
  `).all(req.session.userId);
  res.json(runs);
});

router.post('/', (req, res) => {
  const { job_id, start_datetime, end_datetime, last_task_id, scheduled_time, status, result } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  const stmt = db.prepare(`
    INSERT INTO runs (job_id, start_datetime, end_datetime, last_task_id, scheduled_time, status, result, created_date, modified_date, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  const info = stmt.run(
    job_id,
    start_datetime || null,
    end_datetime || null,
    last_task_id || null,
    scheduled_time || 0,
    status || 'started',
    result || null,
    now,
    now,
    req.session.userId
  );
  
  res.json({ id: info.lastInsertRowid });
});

router.put('/:id', (req, res) => {
  const { end_datetime, last_task_id, status, result } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  const stmt = db.prepare(`
    UPDATE runs
    SET end_datetime = ?, last_task_id = ?, status = ?, result = ?, modified_date = ?, modified_by = ?
    WHERE id = ?
  `);
  
  stmt.run(
    end_datetime || null,
    last_task_id || null,
    status,
    result || null,
    now,
    req.session.userId,
    req.params.id
  );
  
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM runs WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;