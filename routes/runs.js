const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/', (req, res) => {
  // Placeholder: return completed jobs as runs
  const runs = db.prepare(`
    SELECT jobs.id, jobs.status, jobs.created_at, jobs.result, tasks.name as task_name
    FROM jobs
    JOIN tasks ON jobs.task_id = tasks.id
    WHERE tasks.user_id = ? AND jobs.status = 'completed'
  `).all(req.session.userId);
  res.json(runs);
});

module.exports = router;