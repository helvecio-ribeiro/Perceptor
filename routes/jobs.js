const express = require('express');
const router = express.Router();
const db = require('../db');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const {
  canAccessJob,
  getAccessibleJobFilter,
  getExecutableJobFilter,
  isAdmin,
  normalizeExecuteAccessUserIds,
  requireAdmin,
  requireAuth
} = require('./access-control');

function attachJobAccessMetadata(job) {
  if (!job) return job;
  const executeAccessUserIds = normalizeExecuteAccessUserIds(job.execute_access_user_ids, job.user_id);
  return {
    ...job,
    execute_access_user_ids: JSON.stringify(executeAccessUserIds),
    executeAccessUserIds,
  };
}

router.use(requireAuth);

router.get('/', (req, res) => {
  const executionOnly = req.query.executable === 'true';
  const accessFilter = executionOnly
    ? getExecutableJobFilter(req.session.userId, 'jobs')
    : getAccessibleJobFilter(req.session.userId, 'jobs');
  const includeOwnerUsernames = isAdmin(req.session.userId);

  // Support ?all=true for dropdowns that need all results
  if (req.query.all === 'true') {
    const whereSql = accessFilter.clause ? `WHERE ${accessFilter.clause}` : '';
    const jobs = db.prepare(`
      SELECT id, name, description, owner, status, result, created_date, modified_date, modified_by,
             additional_notification_recipients, email_failures_only, user_id, execute_access_user_ids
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
      Object.assign(job, attachJobAccessMetadata(job));
      // Resolve owner ID to username for display
      if (includeOwnerUsernames) {
        job.ownerUsername = userMap[job.owner] || 'Unknown';
      }
      
      job.tasks = db.prepare(`
        SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
               t.qualifier_type, t.qualifier_source, t.input_mapping,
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
           additional_notification_recipients, email_failures_only, user_id, execute_access_user_ids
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
    Object.assign(job, attachJobAccessMetadata(job));
    // Resolve owner ID to username for display
    if (includeOwnerUsernames) {
      job.ownerUsername = userMap[job.owner] || 'Unknown';
    }
    
    job.tasks = db.prepare(`
      SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
             t.qualifier_type, t.qualifier_source, t.input_mapping,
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
  const { name, description, owner, status, tasks, additional_notification_recipients, email_failures_only, execute_access_user_ids } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const executeAccessUserIds = normalizeExecuteAccessUserIds(execute_access_user_ids, req.session.userId);
  
  const stmt = db.prepare(`
    INSERT INTO jobs (user_id, name, description, owner, execute_access_user_ids, status, additional_notification_recipients, email_failures_only, created_date, modified_date, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    req.session.userId,
    name,
    description,
    owner,
    JSON.stringify(executeAccessUserIds),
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
    const taskStmt = db.prepare(`
      INSERT INTO tasks (
        job_id, name, description, engine_id, parameters, output_to, max_retries, task_order,
        qualifier_type, qualifier_source, input_mapping
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      const inputMapping = typeof task.input_mapping === 'object' ? JSON.stringify(task.input_mapping) : (task.input_mapping || '');
      taskStmt.run(
        jobId,
        task.name,
        task.description,
        task.engine_id,
        params,
        task.output_to,
        task.max_retries || 0,
        index,
        task.qualifier_type || 'none',
        task.qualifier_source || '',
        inputMapping
      );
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

  const ownerRow = isAdmin(req.session.userId)
    ? db.prepare('SELECT username FROM users WHERE id = ?').get(job.owner)
    : null;

  Object.assign(job, attachJobAccessMetadata(job));
  job.ownerUsername = ownerRow ? ownerRow.username : '';
  job.tasks = db.prepare(`
    SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
           t.qualifier_type, t.qualifier_source, t.input_mapping,
           e.name as engine_name
    FROM tasks t
    LEFT JOIN engines e ON t.engine_id = e.id
    WHERE t.job_id = ?
    ORDER BY t.task_order ASC
  `).all(job.id);
  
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
    execute_access_user_ids: Array.isArray(job.execute_access_user_ids) ? job.execute_access_user_ids : (job.executeAccessUserIds || []),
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
      SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
             t.qualifier_type, t.qualifier_source, t.input_mapping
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

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colors = {
    ink: '#18212f',
    muted: '#5f6b7c',
    border: '#d6dde8',
    surface: '#ffffff',
    surfaceMuted: '#f7f8fb',
    surfaceSoft: '#eef2f7',
    surfaceDark: '#1e1e1e',
    primary: '#1769e0',
    primarySoft: '#e8f1ff',
    white: '#ffffff',
  };
  // Export typography is mapped from the web design system in public/styles.css / DESIGN_SYSTEM.md.
  // PDFKit uses point sizes instead of CSS pixels, so these values are a document-scale translation
  // of the shared UI tokens rather than a literal 1:1 copy.
  const typeScale = {
    title: 15,       // maps to the compact export title, below --font-size-xl
    section: 8,      // maps to label-sized section headings near --font-size-sm/xs
    cardLabel: 7,    // maps to low-emphasis metadata labels
    body: 9,         // maps to the main export body, near --font-size-sm
    bodyStrong: 10.5,// maps to emphasized card headings, between --font-size-sm and --font-size-md
    meta: 8,         // maps to muted metadata
    metaSoft: 7.5,   // maps to low-emphasis secondary metadata
    code: 7,         // maps to dense monospace output blocks
  };
  const logoPath = path.join(__dirname, '..', 'static', 'logo-versa.png');

  const addHeader = () => {
    const top = doc.page.margins.top;
    const left = doc.page.margins.left;
    doc.save();
    doc.roundedRect(left, top, pageWidth, 68, 12)
      .fillAndStroke(colors.surfaceDark, colors.surfaceDark);
    doc.restore();

    if (fs.existsSync(logoPath)) {
      doc.image(logoPath, left + 16, top + 16, { width: 78 });
    }

    doc.fillColor(colors.white)
      .font('Helvetica-Bold')
      .fontSize(typeScale.title)
      .text('Job Report', left + 112, top + 17, { width: pageWidth - 128 });

    doc.fillColor('#d6dde8')
      .font('Helvetica')
      .fontSize(typeScale.meta)
      .text(`Generated ${new Date().toLocaleString('en-US')}`, left + 112, top + 37, { width: pageWidth - 128 });

    doc.y = top + 86;
  };

  const ensureSpace = (minHeight) => {
    if (doc.y + minHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      addHeader();
    }
  };

  const drawKeyValueGrid = (items) => {
    const gap = 12;
    const colWidth = (pageWidth - gap) / 2;
    let cursorY = doc.y;
    items.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = doc.page.margins.left + (col * (colWidth + gap));
      const y = cursorY + (row * 58);
      doc.save();
      doc.roundedRect(x, y, colWidth, 46, 10)
        .fillAndStroke(colors.surface, colors.border);
      doc.restore();
      doc.fillColor(colors.muted)
        .font('Helvetica-Bold')
        .fontSize(typeScale.cardLabel)
        .text(item.label.toUpperCase(), x + 12, y + 10, { width: colWidth - 24 });
      doc.fillColor(colors.ink)
        .font('Helvetica')
        .fontSize(typeScale.body)
        .text(item.value || '—', x + 12, y + 22, { width: colWidth - 24 });
    });
    doc.y = cursorY + (Math.ceil(items.length / 2) * 58);
  };

  const drawTaskCard = (task, index) => {
    const engineName = engineMap[task.engine_id] || task.engine_name || String(task.engine_id || '');
    const params = formatParams(task.parameters);
    const description = String(task.description || 'No description provided.');
    const cardX = doc.page.margins.left;
    const cardWidth = pageWidth;
    const paramsHeight = params
      ? Math.min(160, Math.max(40, doc.heightOfString(params, { width: cardWidth - 48, align: 'left' }) + 14))
      : 0;
    const descriptionHeight = Math.max(16, doc.heightOfString(description, { width: cardWidth - 32 }));
    const cardHeight = 88 + descriptionHeight + (params ? paramsHeight + 20 : 0) + (task.output_to ? 16 : 0);

    ensureSpace(cardHeight + 18);

    const top = doc.y;
    doc.save();
    doc.roundedRect(cardX, top, cardWidth, cardHeight, 12)
      .fillAndStroke(colors.surface, colors.border);
    doc.restore();

    doc.save();
    doc.roundedRect(cardX + 14, top + 14, 22, 22, 11)
      .fill(colors.primary);
    doc.restore();
    doc.fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(typeScale.body)
      .text(String(index + 1), cardX + 14, top + 19, { width: 22, align: 'center' });

    doc.fillColor(colors.ink)
      .font('Helvetica-Bold')
      .fontSize(typeScale.bodyStrong)
      .text(task.name || `Task ${index + 1}`, cardX + 46, top + 14, { width: cardWidth - 60 });

    const metaParts = [engineName].filter(Boolean);
    if (task.max_retries && Number(task.max_retries) > 0) {
      metaParts.push(`Retries: ${task.max_retries}`);
    }
    if (task.output_to) {
      metaParts.push(`Output: ${task.output_to}`);
    }

    doc.fillColor(colors.muted)
      .font('Helvetica')
      .fontSize(typeScale.metaSoft)
      .text(metaParts.join('  •  '), cardX + 46, top + 30, { width: cardWidth - 60 });

    doc.fillColor(colors.ink)
      .font('Helvetica')
      .fontSize(typeScale.meta)
      .text(description, cardX + 16, top + 49, { width: cardWidth - 32 });

    let cursorY = top + 49 + descriptionHeight + 12;

    if (params) {
      doc.fillColor(colors.muted)
        .font('Helvetica-Bold')
        .fontSize(typeScale.cardLabel)
        .text('PARAMETERS', cardX + 16, cursorY, { width: cardWidth - 32 });
      cursorY += 12;

      doc.save();
      doc.roundedRect(cardX + 16, cursorY, cardWidth - 32, paramsHeight, 10)
        .fill(colors.surfaceSoft);
      doc.restore();

      doc.fillColor(colors.ink)
        .font('Courier')
        .fontSize(typeScale.code)
        .text(params, cardX + 24, cursorY + 8, { width: cardWidth - 48, height: paramsHeight - 16 });
    }

    doc.y = top + cardHeight + 14;
  };

  addHeader();

  doc.fillColor(colors.muted)
    .font('Helvetica-Bold')
    .fontSize(typeScale.section)
    .text('JOB SUMMARY', doc.page.margins.left, doc.y, { width: pageWidth });
  doc.moveDown(0.5);

  drawKeyValueGrid([
    { label: 'Job Name', value: job.name },
    { label: 'Owner', value: job.owner_name || String(job.owner || '') },
    { label: 'Status', value: job.status || 'enabled' },
    { label: 'Notifications', value: job.email_failures_only ? 'Failures only' : 'All run emails' },
  ]);

  if (job.description) {
    const descriptionHeight = doc.heightOfString(job.description, { width: pageWidth - 28, align: 'left' });
    const descriptionBoxHeight = Math.max(52, descriptionHeight + 32);
    ensureSpace(descriptionBoxHeight + 18);
    const descriptionTop = doc.y;
    doc.save();
    doc.roundedRect(doc.page.margins.left, descriptionTop, pageWidth, descriptionBoxHeight, 12)
      .fillAndStroke(colors.primarySoft, colors.border);
    doc.restore();
    doc.fillColor(colors.muted)
      .font('Helvetica-Bold')
      .fontSize(typeScale.cardLabel)
      .text('DESCRIPTION', doc.page.margins.left + 14, descriptionTop + 12, { width: pageWidth - 28 });
    doc.fillColor(colors.ink)
      .font('Helvetica')
      .fontSize(typeScale.meta)
      .text(job.description, doc.page.margins.left + 14, descriptionTop + 28, { width: pageWidth - 28 });
    doc.y = descriptionTop + descriptionBoxHeight + 14;
  }

  doc.fillColor(colors.muted)
    .font('Helvetica-Bold')
    .fontSize(typeScale.section)
    .text('TASKS', doc.page.margins.left, doc.y, { width: pageWidth });
  doc.moveDown(0.8);

  const tasks = Array.isArray(job.tasks) ? job.tasks : [];
  if (tasks.length === 0) {
    doc.font('Helvetica').fontSize(typeScale.body).fillColor(colors.ink).text('No tasks defined.');
  } else {
    tasks.forEach((task, index) => {
      drawTaskCard(task, index);
    });
  }

  doc.end();
});

router.put('/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const { name, description, owner, status, tasks, additional_notification_recipients, email_failures_only, execute_access_user_ids } = req.body;
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  
  const now = Math.floor(Date.now() / 1000);
  const executeAccessUserIds = normalizeExecuteAccessUserIds(execute_access_user_ids, job.user_id);
  db.prepare(`
    UPDATE jobs
    SET name = ?, description = ?, owner = ?, execute_access_user_ids = ?, status = ?, additional_notification_recipients = ?, email_failures_only = ?, modified_date = ?, modified_by = ?
    WHERE id = ?
  `).run(
    name,
    description,
    owner,
    JSON.stringify(executeAccessUserIds),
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
    const taskStmt = db.prepare(`
      INSERT INTO tasks (
        job_id, name, description, engine_id, parameters, output_to, max_retries, task_order,
        qualifier_type, qualifier_source, input_mapping
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    tasks.forEach((task, index) => {
      const params = typeof task.parameters === 'object' ? JSON.stringify(task.parameters) : task.parameters;
      const inputMapping = typeof task.input_mapping === 'object' ? JSON.stringify(task.input_mapping) : (task.input_mapping || '');
      taskStmt.run(
        id,
        task.name,
        task.description,
        task.engine_id,
        params,
        task.output_to,
        task.max_retries || 0,
        index,
        task.qualifier_type || 'none',
        task.qualifier_source || '',
        inputMapping
      );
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
