const express = require('express');
const router = express.Router();
const db = require('../db');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const {
  canAccessJob,
  getAccessibleJobFilter,
  isAdmin,
  requireAdmin,
  requireAuth
} = require('./access-control');

router.use(requireAuth);

router.get('/', (req, res) => {
  const accessFilter = getAccessibleJobFilter(req.session.userId, 'jobs');
  const includeOwnerUsernames = isAdmin(req.session.userId);

  // Support ?all=true for dropdowns that need all results
  if (req.query.all === 'true') {
    const whereSql = accessFilter.clause ? `WHERE ${accessFilter.clause}` : '';
    const jobs = db.prepare(`
      SELECT id, name, description, owner, status, result, created_date, modified_date, modified_by,
             additional_notification_recipients, email_failures_only
      FROM jobs
      ${whereSql}
    `).all(...accessFilter.params);
    
    const userMap = {};
    if (includeOwnerUsernames) {
      const users = db.prepare('SELECT id, username FROM users').all();
      users.forEach(u => userMap[u.id] = u.username);
    }
    
    // Get tasks for each job and resolve owner
    jobs.forEach(job => {
      // Resolve owner ID to username for display
      if (includeOwnerUsernames) {
        job.ownerUsername = userMap[job.owner] || 'Unknown';
      }
      
      job.tasks = db.prepare(`
        SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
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
  const whereSql = accessFilter.clause ? `WHERE ${accessFilter.clause}` : '';
  
  // Get total count
  const totalCount = db.prepare(`SELECT COUNT(*) as count FROM jobs ${whereSql}`).get(...accessFilter.params).count;
  
  const jobs = db.prepare(`
    SELECT id, name, description, owner, status, result, created_date, modified_date, modified_by,
           additional_notification_recipients, email_failures_only
    FROM jobs
    ${whereSql}
    LIMIT ? OFFSET ?
  `).all(...accessFilter.params, pageSize, offset);
  
  const userMap = {};
  if (includeOwnerUsernames) {
    const users = db.prepare('SELECT id, username FROM users').all();
    users.forEach(u => userMap[u.id] = u.username);
  }
  
  // Get tasks for each job and resolve owner
  jobs.forEach(job => {
    // Resolve owner ID to username for display
    if (includeOwnerUsernames) {
      job.ownerUsername = userMap[job.owner] || 'Unknown';
    }
    
    job.tasks = db.prepare(`
      SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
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

router.post('/', requireAdmin, (req, res) => {
  const { name, description, owner, status, tasks, additional_notification_recipients, email_failures_only } = req.body;
  const now = Math.floor(Date.now() / 1000);
  
  const stmt = db.prepare(`
    INSERT INTO jobs (user_id, name, description, owner, status, additional_notification_recipients, email_failures_only, created_date, modified_date, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    req.session.userId,
    name,
    description,
    owner,
    status || 'enabled',
    additional_notification_recipients || '',
    email_failures_only ? 1 : 0,
    now,
    now,
    req.session.userId
  );
  const jobId = result.lastInsertRowid;
  
  // Insert tasks
  if (tasks && Array.isArray(tasks)) {
    const taskStmt = db.prepare('INSERT INTO tasks (job_id, name, description, engine_id, parameters, output_to, max_retries, task_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      taskStmt.run(jobId, task.name, task.description, task.engine_id, params, task.output_to, task.max_retries || 0, index);
    });
  }
  
  res.json({ id: jobId });
});

router.get('/:id', (req, res) => {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!canAccessJob(req.session.userId, job.id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  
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
  if (!canAccessJob(req.session.userId, job.id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  res.json({ result: job.result ? JSON.parse(job.result) : null });
});

function sanitizeFileName(name) {
  return (name || 'job')
    .toString()
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .substring(0, 60) || 'job';
}

function normalizeJobData(payload) {
  const job = payload || {};
  const tasks = Array.isArray(job.tasks) ? job.tasks : [];
  return {
    id: job.id || null,
    name: job.name || '',
    description: job.description || '',
    owner: job.owner || null,
    owner_name: job.owner_name || job.ownerName || '',
    status: job.status || '',
    additional_notification_recipients: job.additional_notification_recipients || '',
    email_failures_only: job.email_failures_only || 0,
    tasks
  };
}

router.post('/pdf', requireAdmin, (req, res) => {
  const jobPayload = normalizeJobData(req.body);
  let job = jobPayload;

  if ((!job.tasks || job.tasks.length === 0) && job.id) {
    const dbJob = db.prepare('SELECT id, name, description, owner, status FROM jobs WHERE id = ?').get(job.id);
    if (!dbJob) return res.status(404).json({ error: 'Job not found' });
    const ownerRow = db.prepare('SELECT username FROM users WHERE id = ?').get(dbJob.owner);
    const tasks = db.prepare(`
      SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order
      FROM tasks t
      WHERE t.job_id = ?
      ORDER BY t.task_order ASC
    `).all(dbJob.id);
    job = {
      ...dbJob,
      owner_name: ownerRow ? ownerRow.username : '',
      tasks
    };
  }

  const engineRows = db.prepare('SELECT id, name FROM engines').all();
  const engineMap = {};
  engineRows.forEach(row => {
    engineMap[row.id] = row.name;
  });

  const fileName = `${sanitizeFileName(job.name || 'job')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

  const doc = new PDFDocument({ margin: 48, size: 'A4' });
  doc.pipe(res);

  const ensureSpace = (minHeight) => {
    if (doc.y + minHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
  };

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const sectionFontSize = 13;
  const bodyFontSize = 10;
  const indentSize = 12;

  const writeFieldBlock = (label, value) => {
    const safeValue = value === null || value === undefined ? '' : String(value);
    doc.font('Helvetica-Bold').fontSize(bodyFontSize).text(label);
    doc.font('Helvetica').fontSize(bodyFontSize).text(safeValue, { indent: indentSize, width: pageWidth - indentSize });
    doc.moveDown(0.4);
  };

  const drawSeparator = () => {
    const y = doc.y + 4;
    doc.save();
    doc.strokeColor('#333333').lineWidth(1);
    doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.width - doc.page.margins.right, y).stroke();
    doc.restore();
    doc.moveDown(0.8);
  };

  const formatParams = (value) => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value, null, 2);
      } catch (_) {
        return String(value);
      }
    }
    return String(value);
  };

  const logoPath = path.join(__dirname, '..', 'static', 'logo.png');
  const headerTop = doc.page.margins.top;
  if (fs.existsSync(logoPath)) {
    doc.image(logoPath, doc.page.margins.left, headerTop, { width: 60 });
  }

  doc.y = headerTop;
  doc.fontSize(18).font('Helvetica-Bold').text('Versa Job Summary', {
    align: 'right',
    width: pageWidth
  });
  doc.fontSize(9).font('Helvetica').text(`Generated: ${new Date().toISOString()}`, {
    align: 'right',
    width: pageWidth
  });

  doc.y = headerTop + 70;
  doc.moveDown(0.5);
  writeFieldBlock('Job Name', job.name);
  writeFieldBlock('Description', job.description);
  writeFieldBlock('Owner', job.owner_name || job.owner || '');
  writeFieldBlock('Status', job.status);

  drawSeparator();
  doc.moveDown(0.6);

  const tasks = Array.isArray(job.tasks) ? job.tasks : [];
  if (tasks.length === 0) {
    doc.font('Helvetica').fontSize(11).text('No tasks defined.');
  } else {
    tasks.forEach((task, index) => {
      ensureSpace(140);
      const taskName = task.name || '';
      doc.font('Helvetica-Bold').fontSize(12).text(`Task ${index + 1}: ${taskName}`);
      doc.moveDown(0.3);

      const engineName = engineMap[task.engine_id] || task.engine_name || '';
      writeFieldBlock('Description', task.description || '');
      writeFieldBlock('Engine', engineName || task.engine_id || '');
      if (task.output_to) {
        writeFieldBlock('Output To', task.output_to);
      }
      if (task.max_retries && Number(task.max_retries) > 0) {
        writeFieldBlock('Max Retries', task.max_retries);
      }

      const params = formatParams(task.parameters);
      if (params) {
        doc.font('Helvetica-Bold').fontSize(bodyFontSize).text('Parameters');
        doc.font('Courier').fontSize(9).text(params, { indent: indentSize, width: pageWidth - indentSize });
        doc.font('Helvetica');
      }

      drawSeparator();
    });
  }

  doc.end();
});

router.put('/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const { name, description, owner, status, tasks, additional_notification_recipients, email_failures_only } = req.body;
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    UPDATE jobs
    SET name = ?, description = ?, owner = ?, status = ?, additional_notification_recipients = ?, email_failures_only = ?, modified_date = ?, modified_by = ?
    WHERE id = ?
  `).run(
    name,
    description,
    owner,
    status || job.status,
    additional_notification_recipients || '',
    email_failures_only ? 1 : 0,
    now,
    req.session.userId,
    id
  );
  
  // Update tasks if provided
  if (tasks && Array.isArray(tasks)) {
    // Delete existing tasks
    db.prepare('DELETE FROM tasks WHERE job_id = ?').run(id);
    
    // Insert new tasks
    const taskStmt = db.prepare('INSERT INTO tasks (job_id, name, description, engine_id, parameters, output_to, max_retries, task_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      taskStmt.run(id, task.name, task.description, task.engine_id, params, task.output_to, task.max_retries || 0, index);
    });
  }
  
  res.json({ success: true });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  // Tasks will be deleted automatically due to ON DELETE CASCADE
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  res.json({ success: true });
});

module.exports = router;
