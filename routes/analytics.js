const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

router.get('/users', (req, res) => {
  const { days = 7 } = req.query;
  const daysAgo = Math.floor(Date.now() / 1000) - (days * 24 * 60 * 60);
  
  const results = db.prepare(`
    SELECT DATE(created_date, 'unixepoch') as date, COUNT(*) as count
    FROM users
    WHERE created_date >= ?
    GROUP BY date
    ORDER BY date ASC
  `).all(daysAgo);
  
  res.json(results);
});

router.get('/jobs', (req, res) => {
  const { days = 7 } = req.query;
  const daysAgo = Math.floor(Date.now() / 1000) - (days * 24 * 60 * 60);
  
  const results = db.prepare(`
    SELECT DATE(created_date, 'unixepoch') as date, COUNT(*) as count
    FROM jobs
    WHERE created_date >= ?
    GROUP BY date
    ORDER BY date ASC
  `).all(daysAgo);
  
  res.json(results);
});

router.get('/runs', (req, res) => {
  const { days = 7 } = req.query;
  const daysAgo = Math.floor(Date.now() / 1000) - (days * 24 * 60 * 60);
  
  const result = db.prepare(`
    SELECT COUNT(*) as count
    FROM runs
    WHERE created_date >= ?
  `).get(daysAgo);
  
  res.json({ count: result.count });
});

router.get('/runs/status', (req, res) => {
  const { days = 7 } = req.query;
  const daysAgo = Math.floor(Date.now() / 1000) - (days * 24 * 60 * 60);
  
  const results = db.prepare(`
    SELECT status, COUNT(*) as count
    FROM runs
    WHERE created_date >= ?
    GROUP BY status
    ORDER BY status ASC
  `).all(daysAgo);
  
  res.json(results);
});

module.exports = router;
