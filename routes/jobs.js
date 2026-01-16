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
    const jobs = db.prepare(`
      SELECT id, name, description, owner, status, result, created_date, modified_date, modified_by
      FROM jobs
    `).all();
    
    // Get all users for owner resolution
    const users = db.prepare('SELECT id, username FROM users').all();
    const userMap = {};
    users.forEach(u => userMap[u.id] = u.username);
    
    // Get tasks for each job and resolve owner
    jobs.forEach(job => {
      // Resolve owner ID to username for display
      job.ownerUsername = userMap[job.owner] || 'Unknown';
      
      job.tasks = db.prepare(`
        SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_dir, t.max_retries, t.task_order,
               e.name as engine_name
        FROM tasks t
        LEFT JOIN engines e ON t.engine_id = e.id
        WHERE t.job_id = ?
        ORDER BY t.task_order ASC
      `).all(job.id);
      
      // Parse parameters if it's JSON
      job.tasks.forEach(task => {
        try {
          task.parameters = JSON.parse(task.parameters);
        } catch (e) {
          // Keep as string if not valid JSON
        }
      });
    });
    
    return res.json(jobs);
  }
  
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  
  // Get total count
  const totalCount = db.prepare('SELECT COUNT(*) as count FROM jobs').get().count;
  
  const jobs = db.prepare(`
    SELECT id, name, description, owner, status, result, created_date, modified_date, modified_by
    FROM jobs
    LIMIT ? OFFSET ?
  `).all(pageSize, offset);
  
  // Get all users for owner resolution
  const users = db.prepare('SELECT id, username FROM users').all();
  const userMap = {};
  users.forEach(u => userMap[u.id] = u.username);
  
  // Get tasks for each job and resolve owner
  jobs.forEach(job => {
    // Resolve owner ID to username for display
    job.ownerUsername = userMap[job.owner] || 'Unknown';
    
    job.tasks = db.prepare(`
      SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_dir, t.max_retries, t.task_order,
             e.name as engine_name
      FROM tasks t
      LEFT JOIN engines e ON t.engine_id = e.id
      WHERE t.job_id = ?
      ORDER BY t.task_order ASC
    `).all(job.id);
    
    // Parse parameters if it's JSON
    job.tasks.forEach(task => {
      try {
        task.parameters = JSON.parse(task.parameters);
      } catch (e) {
        // Keep as string if not valid JSON
      }
    });
  });
  
  res.json({ data: jobs, total: totalCount });
});

router.post('/', (req, res) => {
  const { name, description, owner, status, tasks } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  const stmt = db.prepare('INSERT INTO jobs (user_id, name, description, owner, status, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const result = stmt.run(req.session.userId, name, description, owner, status || 'enabled', now, now, req.session.userId);
  const jobId = result.lastInsertRowid;
  
  // Insert tasks
  if (tasks && Array.isArray(tasks)) {
    const taskStmt = db.prepare('INSERT INTO tasks (job_id, name, description, engine_id, parameters, output_dir, max_retries, task_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      taskStmt.run(jobId, task.name, task.description, task.engine_id, params, task.output_dir, task.max_retries || 0, index);
    });
  }
  
  res.json({ id: jobId });
});

router.get('/:id', (req, res) => {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  job.tasks = db.prepare('SELECT * FROM tasks WHERE job_id = ? ORDER BY task_order ASC').all(job.id);
  
  // Parse parameters
  job.tasks.forEach(task => {
    try {
      task.parameters = JSON.parse(task.parameters);
    } catch (e) {
      // Keep as string
    }
  });
  
  res.json(job);
});

router.get('/:id/result', (req, res) => {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ result: job.result ? JSON.parse(job.result) : null });
});

router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { name, description, owner, status, tasks } = req.body;
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE jobs SET name = ?, description = ?, owner = ?, status = ?, modified_date = ?, modified_by = ? WHERE id = ?')
    .run(name, description, owner, status || job.status, now, req.session.userId, id);
  
  // Update tasks if provided
  if (tasks && Array.isArray(tasks)) {
    // Delete existing tasks
    db.prepare('DELETE FROM tasks WHERE job_id = ?').run(id);
    
    // Insert new tasks
    const taskStmt = db.prepare('INSERT INTO tasks (job_id, name, description, engine_id, parameters, output_dir, max_retries, task_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      taskStmt.run(id, task.name, task.description, task.engine_id, params, task.output_dir, task.max_retries || 0, index);
    });
  }
  
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  // Tasks will be deleted automatically due to ON DELETE CASCADE
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;