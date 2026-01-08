const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/jobs', (req, res) => {
  const jobs = db.prepare(`
    SELECT jobs.id, jobs.status, jobs.created_at, jobs.result, tasks.name as task_name, jobs.created_date, jobs.modified_date, jobs.modified_by
    FROM jobs
    JOIN tasks ON jobs.task_id = tasks.id
    WHERE tasks.user_id = ?
  `).all(req.session.userId);
  res.json(jobs);
});

router.post('/jobs', (req, res) => {
  const { task_id } = req.body;
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(task_id, req.session.userId);
  if (!task) return res.status(403).json({ error: 'Invalid task' });
  const now = Math.floor(Date.now() / 1000);
  const stmt = db.prepare('INSERT INTO jobs (task_id, status, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?)');
  const result = stmt.run(task_id, 'pending', now, now, req.session.userId);
  res.json({ id: result.lastInsertRowid });
});

router.get('/jobs/:id/result', (req, res) => {
  const job = db.prepare(`
    SELECT jobs.*, tasks.user_id
    FROM jobs
    JOIN tasks ON jobs.task_id = tasks.id
    WHERE jobs.id = ?
  `).get(req.params.id);
  if (!job || job.user_id !== req.session.userId) return res.status(403).json({ error: 'Access denied' });
  res.json({ result: job.result ? JSON.parse(job.result) : null });
});

router.put('/jobs/:id', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const job = db.prepare(`
    SELECT jobs.*, tasks.user_id
    FROM jobs
    JOIN tasks ON jobs.task_id = tasks.id
    WHERE jobs.id = ?
  `).get(id);
  if (!job || job.user_id !== req.session.userId) return res.status(403).json({ error: 'Job not found' });
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE jobs SET status = ?, modified_date = ?, modified_by = ? WHERE id = ?').run(status, now, req.session.userId, id);
  res.json({ success: true });
});

router.delete('/jobs/:id', (req, res) => {
  const { id } = req.params;
  const job = db.prepare(`
    SELECT jobs.*, tasks.user_id
    FROM jobs
    JOIN tasks ON jobs.task_id = tasks.id
    WHERE jobs.id = ?
  `).get(id);
  if (!job || job.user_id !== req.session.userId) return res.status(403).json({ error: 'Job not found' });
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;