const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { requireAdmin, requireAuth } = require('./access-control');

const router = express.Router();

router.use(requireAuth);
router.use(requireAdmin);

function listFilesInDir(dirPath, predicate = () => true) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  return fs.readdirSync(dirPath)
    .filter((name) => predicate(name) && fs.statSync(path.join(dirPath, name)).isFile())
    .sort((a, b) => a.localeCompare(b));
}

router.get('/python-scripts', (req, res) => {
  try {
    const pythonDir = path.join(__dirname, '..', 'python');
    const scripts = listFilesInDir(pythonDir, (name) => name.endsWith('.py'))
      .filter((name) => name !== '__init__.py')
      .map((name) => ({ name }));
    res.json({ data: scripts });
  } catch (error) {
    console.error('Failed to list python scripts:', error);
    res.status(500).json({ error: 'Failed to list python scripts.' });
  }
});

router.get('/ui-flows', (req, res) => {
  try {
    const flowsDir = path.join(__dirname, '..', 'ui_flows');
    const flows = listFilesInDir(flowsDir, (name) => name.endsWith('.json')).map((name) => ({ name }));
    res.json({ data: flows });
  } catch (error) {
    console.error('Failed to list UI flows:', error);
    res.status(500).json({ error: 'Failed to list UI flows.' });
  }
});

router.get('/dynamic-tables', (req, res) => {
  try {
    const tables = db.prepare(`
      SELECT id, name, description, table_name
      FROM layouts
      ORDER BY name COLLATE NOCASE ASC, table_name COLLATE NOCASE ASC
    `).all();
    res.json({ data: tables });
  } catch (error) {
    console.error('Failed to list dynamic tables:', error);
    res.status(500).json({ error: 'Failed to list dynamic tables.' });
  }
});

router.get('/jobs', (req, res) => {
  try {
    const jobs = db.prepare(`
      SELECT id, name, description, status
      FROM jobs
      ORDER BY name COLLATE NOCASE ASC, id ASC
    `).all();
    res.json({ data: jobs });
  } catch (error) {
    console.error('Failed to list jobs:', error);
    res.status(500).json({ error: 'Failed to list jobs.' });
  }
});

router.get('/settings-keys', (req, res) => {
  try {
    const keys = db.prepare(`
      SELECT id, key
      FROM settings
      ORDER BY key COLLATE NOCASE ASC
    `).all();
    res.json({ data: keys });
  } catch (error) {
    console.error('Failed to list settings keys:', error);
    res.status(500).json({ error: 'Failed to list settings keys.' });
  }
});

module.exports = router;
