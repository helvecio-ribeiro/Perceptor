const express = require('express');
const router = express.Router();
const db = require('../db');
const { sendRunCompletionEmail } = require('../emailer');
const {
  canAccessJob,
  canAccessRun,
  getAccessibleJobFilter,
  requireAuth
} = require('./access-control');

router.use(requireAuth);

router.get('/', (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const pageSize = parseInt(req.query.pageSize) || 50;
  const offset = (page - 1) * pageSize;
  const jobId = req.query.job_id ? parseInt(req.query.job_id, 10) : null;
  const hasJobFilter = Number.isInteger(jobId) && jobId > 0;
  const runIdMin = req.query.run_id_min ? parseInt(req.query.run_id_min, 10) : null;
  const hasRunIdMin = hasJobFilter && Number.isInteger(runIdMin) && runIdMin > 0;
  const whereClauses = [];
  const params = [];
  const accessFilter = getAccessibleJobFilter(req.session.userId, 'jobs');

  if (accessFilter.clause) {
    whereClauses.push(accessFilter.clause);
    params.push(...accessFilter.params);
  }

  if (hasJobFilter) {
    whereClauses.push('runs.job_id = ?');
    params.push(jobId);
  }
  if (hasRunIdMin) {
    whereClauses.push('runs.id >= ?');
    params.push(runIdMin);
  }
  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  
  // Get total count
  const totalCount = db.prepare(`SELECT COUNT(*) as count FROM runs ${whereSql}`).get(params).count;
  
  const runs = db.prepare(`
    SELECT 
      runs.id,
      runs.job_id,
      runs.start_datetime,
      runs.end_datetime,
      runs.last_task_id,
      runs.last_task_executed_id,
      runs.status,
      runs.result,
      runs.scheduled_time,
      runs.repeat_enabled,
      runs.repeat_value,
      runs.repeat_unit,
      jobs.name as job_name,
      COALESCE(tasks.name, runs.last_task_name) as last_task_name
    FROM runs
    JOIN jobs ON runs.job_id = jobs.id
    LEFT JOIN tasks ON runs.last_task_executed_id = tasks.id
    ${whereSql}
    ORDER BY runs.created_date DESC
    LIMIT ? OFFSET ?
  `).all([...params, pageSize, offset]);
  res.json({ data: runs, total: totalCount });
});

router.get('/outcomes', (req, res) => {
  const jobId = req.query.job_id ? parseInt(req.query.job_id, 10) : null;
  const hasJobFilter = Number.isInteger(jobId) && jobId > 0;
  const runIdMin = req.query.run_id_min ? parseInt(req.query.run_id_min, 10) : null;
  const hasRunIdMin = hasJobFilter && Number.isInteger(runIdMin) && runIdMin > 0;
  const limit = 20;
  const whereClauses = ["runs.status IN ('finished', 'error', 'aborted')"];
  const params = [];
  const accessFilter = getAccessibleJobFilter(req.session.userId, 'jobs');

  if (accessFilter.clause) {
    whereClauses.push(accessFilter.clause);
    params.push(...accessFilter.params);
  }

  if (hasJobFilter) {
    whereClauses.push('runs.job_id = ?');
    params.push(jobId);
  }
  if (hasRunIdMin) {
    whereClauses.push('runs.id >= ?');
    params.push(runIdMin);
  }
  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const rows = hasRunIdMin
    ? db.prepare(`
      SELECT runs.id, runs.status, runs.created_date, jobs.name as job_name
      FROM runs
      JOIN jobs ON runs.job_id = jobs.id
      ${whereSql}
      ORDER BY runs.id ASC
      LIMIT ?
    `).all([...params, limit])
    : db.prepare(`
      SELECT * FROM (
        SELECT runs.id, runs.status, runs.created_date, jobs.name as job_name
        FROM runs
        JOIN jobs ON runs.job_id = jobs.id
        ${whereSql}
        ORDER BY runs.id DESC
        LIMIT ?
      )
      ORDER BY id ASC
    `).all([...params, limit]);

  const data = rows.map(row => ({
    id: row.id,
    value: row.status === 'finished' ? 100 : 0,
    job_name: row.job_name,
    status: row.status,
    created_date: row.created_date
  }));

  res.json(data);
});

router.post('/', (req, res) => {
  const { job_id, start_datetime, end_datetime, last_task_id, scheduled_time, status, result, repeat_enabled, repeat_value, repeat_unit } = req.body;
  const now = Math.floor(Date.now() / 1000);
  if (!canAccessJob(req.session.userId, job_id)) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const job = db.prepare('SELECT additional_notification_recipients FROM jobs WHERE id = ?').get(job_id);
  const additionalRecipients = job ? job.additional_notification_recipients || '' : '';
  
  const stmt = db.prepare(`
    INSERT INTO runs (job_id, start_datetime, end_datetime, last_task_id, scheduled_time, status, result, repeat_enabled, repeat_value, repeat_unit, additional_notification_recipients, created_date, modified_date, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  const info = stmt.run(
    job_id,
    start_datetime || null,
    end_datetime || null,
    last_task_id || null,
    scheduled_time || 0,
    status || 'started',
    result || null,
    repeat_enabled || 0,
    repeat_value || 0,
    repeat_unit || 'hours',
    additionalRecipients,
    now,
    now,
    req.session.userId
  );
  
  res.json({ id: info.lastInsertRowid });
});

router.put('/:id', async (req, res) => {
  if (!canAccessRun(req.session.userId, req.params.id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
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
  
  // If status is 'aborted', send email notification
  if (status === 'aborted') {
    const run = db.prepare(`
      SELECT r.id, r.job_id, r.additional_notification_recipients,
             j.name as job_name, j.owner, u.email as owner_email
      FROM runs r
      LEFT JOIN jobs j ON r.job_id = j.id
      LEFT JOIN users u ON j.owner = u.id
      WHERE r.id = ?
    `).get(req.params.id);
    
    if (run && run.owner_email) {
      sendRunCompletionEmail(run.id, run.job_name, 'aborted', run.owner_email, run.additional_notification_recipients)
        .catch(err => console.error('[Email] Error sending aborted notification:', err));
    }
  }
  
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  if (!canAccessRun(req.session.userId, req.params.id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  db.prepare('DELETE FROM runs WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
