const express = require('express');
const router = express.Router();
const db = require('../db');
const fs = require('fs');
const path = require('path');
const { sendRunCompletionEmail } = require('../emailer');
const {
  canExecuteJob,
  canAccessRun,
  getExecutableJobFilter,
  requireAdmin,
  requireAuth
} = require('./access-control');

router.use(requireAuth);

function purgeRunArtifacts(runId) {
  const logsDir = path.join(__dirname, '..', 'logs');
  const tmpRunDir = path.join(logsDir, 'tmp', `run_${runId}`);
  const candidates = [
    path.join(logsDir, `run_${runId}.log`),
    path.join(logsDir, `run_${runId}_replay.mp4`),
  ];

  try {
    if (fs.existsSync(logsDir)) {
      fs.readdirSync(logsDir).forEach((name) => {
        if (name.startsWith(`run_${runId}_replay_`) || name.startsWith(`run_${runId}_error-step-`)) {
          candidates.push(path.join(logsDir, name));
        }
      });
    }
  } catch (_) {
    // Ignore log listing errors during purge.
  }

  candidates.forEach((artifactPath) => {
    try {
      if (fs.existsSync(artifactPath)) {
        fs.rmSync(artifactPath, { force: true, recursive: true });
      }
    } catch (_) {
      // Ignore individual artifact cleanup errors.
    }
  });

  try {
    if (fs.existsSync(tmpRunDir)) {
      fs.rmSync(tmpRunDir, { force: true, recursive: true });
    }
  } catch (_) {
    // Ignore tmp directory cleanup errors.
  }
}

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
  const accessFilter = getExecutableJobFilter(req.session.userId, 'jobs');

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
  const accessFilter = getExecutableJobFilter(req.session.userId, 'jobs');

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
  if (!canExecuteJob(req.session.userId, job_id)) {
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

router.post('/purge', requireAdmin, (req, res) => {
  const jobId = Number(req.body?.job_id);
  const maxRunId = Number(req.body?.max_run_id);

  if (!Number.isInteger(jobId) || jobId <= 0) {
    return res.status(400).json({ error: 'job_id is required' });
  }
  if (!Number.isInteger(maxRunId) || maxRunId <= 0) {
    return res.status(400).json({ error: 'max_run_id is required' });
  }

  const job = db.prepare('SELECT id, name FROM jobs WHERE id = ?').get(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  const runsToDelete = db.prepare(`
    SELECT id
    FROM runs
    WHERE job_id = ?
      AND id <= ?
    ORDER BY id ASC
  `).all(jobId, maxRunId);

  const purgeTransaction = db.transaction((runIds) => {
    const deleteRunInputs = db.prepare('DELETE FROM run_inputs WHERE run_id = ?');
    const deleteRunOutputs = db.prepare('DELETE FROM run_task_outputs WHERE run_id = ?');
    const deleteRunState = db.prepare('DELETE FROM run_task_state WHERE run_id = ?');
    const deleteRuns = db.prepare('DELETE FROM runs WHERE id = ?');

    runIds.forEach(({ id }) => {
      deleteRunInputs.run(id);
      deleteRunOutputs.run(id);
      deleteRunState.run(id);
      deleteRuns.run(id);
    });
  });

  purgeTransaction(runsToDelete);
  runsToDelete.forEach(({ id }) => purgeRunArtifacts(id));

  res.json({
    success: true,
    deleted: runsToDelete.length,
    job_id: jobId,
    max_run_id: maxRunId,
  });
});

module.exports = router;
