const db = require('./db');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sendRunCompletionEmail } = require('./emailer');
const { decryptEncryptedValue } = require('./lib/security-config');
const { canExecuteJob } = require('./routes/access-control');

// Decrypt encrypted setting values
function decryptSetting(text) {
  try {
    return decryptEncryptedValue(text, 'scheduler runtime');
  } catch (e) {
    console.error('[Macros] Decryption failed:', e.message);
    return text; // Return encrypted value if decryption fails
  }
}

// Ensure logs directory exists
const LOGS_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOGS_DIR)) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}
const TMP_DIR = path.join(LOGS_DIR, 'tmp');
if (!fs.existsSync(TMP_DIR)) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

// In-memory run queue
const runQueue = [];
let activeRunProcessors = 0;
const activeRunIds = new Set();

// Map to store log streams for active runs
const runLogStreams = new Map();

function nowEpoch() {
  return Math.floor(Date.now() / 1000);
}

function formatRunLogTimestamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

function formatRunLogMessage(message, date = new Date()) {
  const normalized = String(message ?? '').replace(/\r\n/g, '\n');
  const timestamp = formatRunLogTimestamp(date);
  const lines = normalized.split('\n');
  return `${lines.map((line) => (line ? `[${timestamp}] ${line}` : '')).join('\n')}\n`;
}

function getRunTempDir(runId) {
  if (!runId) {
    return TMP_DIR;
  }
  const runTempDir = path.join(TMP_DIR, `run_${runId}`);
  if (!fs.existsSync(runTempDir)) {
    fs.mkdirSync(runTempDir, { recursive: true });
  }
  return runTempDir;
}

function getEtcDirAbsolute() {
  return path.join(__dirname, 'etc');
}

function getEtcDirRelative(runId) {
  if (!runId) {
    return 'etc';
  }
  return path.relative(getRunTempDir(runId), getEtcDirAbsolute()) || '.';
}

function routePathToRunTemp(text, runId) {
  if (!text || typeof text !== 'string' || !runId) {
    return text;
  }

  const runTempDir = getRunTempDir(runId);
  const sharedTmpPrefix = `${runTempDir}${path.sep}`;
  let result = text.split(sharedTmpPrefix).join('./');
  result = result.replace(/(^|[\s"'=])\.?\/?logs\/tmp\/run_\d+\//g, (match, prefix) => `${prefix}./`);
  result = result.replace(/(^|[\s"'=])\.?\/?logs\/tmp\//g, (match, prefix) => `${prefix}./`);
  return result;
}

function maskTextValues(value) {
  if (typeof value === 'string') {
    return '[some text]';
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskTextValues(item));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).reduce((acc, [key, item]) => {
      acc[key] = maskTextValues(item);
      return acc;
    }, {});
  }
  return value;
}

function formatRedactedTaskInput(rawValue, fallback = '[some text]') {
  if (rawValue == null) {
    return fallback;
  }
  if (typeof rawValue !== 'string') {
    try {
      return JSON.stringify(maskTextValues(rawValue), null, 2);
    } catch (_) {
      return fallback;
    }
  }
  try {
    return JSON.stringify(maskTextValues(JSON.parse(rawValue)), null, 2);
  } catch (_) {
    return fallback;
  }
}

function normalizeTaskOutputText(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const maxLength = 65535;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function recordTaskOutput(runId, task, { text = '', file = null } = {}) {
  const normalizedText = normalizeTaskOutputText(text);
  const normalizedFile = file && typeof file === 'string' ? file : null;
  db.prepare(`
    INSERT INTO run_task_outputs (
      run_id,
      task_id,
      task_name,
      output_text,
      output_file,
      created_date
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(run_id, task_id) DO UPDATE SET
      task_name = excluded.task_name,
      output_text = excluded.output_text,
      output_file = excluded.output_file,
      created_date = excluded.created_date
  `).run(runId, task.id, task.name || '', normalizedText, normalizedFile, nowEpoch());
}

function getPreviousTaskOutput(runId) {
  return db.prepare(`
    SELECT output_text, output_file, task_id, task_name
    FROM run_task_outputs
    WHERE run_id = ?
    ORDER BY created_date DESC, id DESC
    LIMIT 1
  `).get(runId) || null;
}

function getRunInputsMap(runId) {
  if (!runId) return {};
  const rows = db.prepare(`
    SELECT key, value
    FROM run_inputs
    WHERE run_id = ?
    ORDER BY key ASC
  `).all(runId);
  return rows.reduce((acc, row) => {
    if (row && row.key) {
      acc[row.key] = row.value ?? '';
    }
    return acc;
  }, {});
}

function storeRunInputs(runId, inputs = {}) {
  if (!runId || !inputs || typeof inputs !== 'object') {
    return;
  }
  const stmt = db.prepare(`
    INSERT INTO run_inputs (run_id, key, value, created_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(run_id, key) DO UPDATE SET
      value = excluded.value,
      created_date = excluded.created_date
  `);
  const timestamp = nowEpoch();
  Object.entries(inputs).forEach(([key, value]) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey) return;
    stmt.run(runId, normalizedKey, String(value ?? ''), timestamp);
  });
}

function loadTaskState(runId, taskId) {
  if (!runId || !taskId) return null;
  const row = db.prepare(`
    SELECT state_json
    FROM run_task_state
    WHERE run_id = ? AND task_id = ?
  `).get(runId, taskId);
  if (!row || !row.state_json) return null;
  try {
    return JSON.parse(row.state_json);
  } catch (_) {
    return null;
  }
}

function storeTaskState(runId, taskId, state) {
  if (!runId || !taskId) return;
  const timestamp = nowEpoch();
  db.prepare(`
    INSERT INTO run_task_state (run_id, task_id, state_json, created_date, modified_date)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(run_id, task_id) DO UPDATE SET
      state_json = excluded.state_json,
      modified_date = excluded.modified_date
  `).run(runId, taskId, JSON.stringify(state || {}), timestamp, timestamp);
}

function clearTaskState(runId, taskId) {
  if (!runId || !taskId) return;
  db.prepare('DELETE FROM run_task_state WHERE run_id = ? AND task_id = ?').run(runId, taskId);
}

function isRunQueued(runId) {
  return runQueue.some((item) => item.runId === runId);
}

function enqueueRun(runId, meta = {}) {
  const numericRunId = Number(runId);
  if (!Number.isInteger(numericRunId) || numericRunId <= 0) {
    return false;
  }
  if (isRunQueued(numericRunId)) {
    return false;
  }
  if (meta.allowIfActive !== true && activeRunIds.has(numericRunId)) {
    return false;
  }
  runQueue.push({
    runId: numericRunId,
    enqueuedAt: Date.now(),
    source: meta.source || 'scheduler',
  });
  return true;
}

function clearQueuedRun(runId) {
  for (let i = runQueue.length - 1; i >= 0; i -= 1) {
    if (runQueue[i].runId === runId) {
      runQueue.splice(i, 1);
    }
  }
}

function resolveReadableTextFilePath(value, runId = null) {
  const candidate = String(value || '').trim();
  if (!candidate) return null;

  const pathsToCheck = [];
  if (path.isAbsolute(candidate)) {
    pathsToCheck.push(candidate);
  } else {
    pathsToCheck.push(path.resolve(getRunTempDir(runId), candidate));
    pathsToCheck.push(path.join(process.cwd(), candidate));
    pathsToCheck.push(path.join(__dirname, 'logs', 'tmp', candidate));
  }

  for (const candidatePath of pathsToCheck) {
    try {
      if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        return candidatePath;
      }
    } catch (_) {
      // Ignore invalid candidates.
    }
  }
  return null;
}

function substituteRuntimeOutputMacros(text, runId, runtimeContext = {}) {
  if (!text || typeof text !== 'string' || !runId) {
    return text;
  }
  let result = text;
  const requiresTaskOutput = result.includes('{TASK_OUTPUT}');
  const requiresTaskFile = result.includes('{TASK_FILE}');

  if (result.includes('{ITEM}')) {
    if (runtimeContext.item == null) {
      throw new Error('Missing ITEM for this task execution');
    }
    result = result.replace(/\{ITEM\}/g, String(runtimeContext.item));
  }
  if (result.includes('{ITEM_INDEX}')) {
    if (runtimeContext.itemIndex == null) {
      throw new Error('Missing ITEM_INDEX for this task execution');
    }
    result = result.replace(/\{ITEM_INDEX\}/g, String(runtimeContext.itemIndex));
  }
  if (result.includes('{RUN_TEMP_DIR}')) {
    result = result.replace(/\{RUN_TEMP_DIR\}/g, '.');
  }
  if (result.includes('{ETC_DIR}')) {
    result = result.replace(/\{ETC_DIR\}/g, getEtcDirRelative(runId));
  }

  const runInputs = runtimeContext.runInputs || getRunInputsMap(runId);
  Object.entries(runInputs).forEach(([key, value]) => {
    const tag = `{${key}}`;
    if (result.includes(tag)) {
      result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value ?? ''));
    }
  });

  if (!requiresTaskOutput && !requiresTaskFile) {
    return routePathToRunTemp(result, runId);
  }

  const previousOutput = getPreviousTaskOutput(runId);
  if (requiresTaskOutput) {
    if (!previousOutput || !previousOutput.output_text) {
      throw new Error('Missing TASK_OUTPUT for the previous successful task in this run');
    }
    result = result.replace(/\{TASK_OUTPUT\}/g, previousOutput.output_text);
  }
  if (requiresTaskFile) {
    if (!previousOutput || !previousOutput.output_file) {
      throw new Error('Missing TASK_FILE for the previous successful task in this run');
    }
    result = result.replace(/\{TASK_FILE\}/g, previousOutput.output_file);
  }
  return routePathToRunTemp(result, runId);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseTaskInputMapping(task, runId, runtimeContext = {}) {
  const raw = task?.input_mapping;
  if (!raw) return {};
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return Object.entries(parsed).reduce((acc, [key, value]) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey) return acc;
    const normalizedValue = typeof value === 'string'
      ? substituteMacros(value, runId, runtimeContext)
      : String(value ?? '');
    acc[normalizedKey] = normalizedValue;
    return acc;
  }, {});
}

function resolveIterationItems(sourceExpression, runId, runtimeContext = {}) {
  const substituted = substituteMacros(String(sourceExpression || ''), runId, runtimeContext);
  const trimmed = substituted.trim();
  if (!trimmed) {
    return [];
  }

  const filePath = resolveReadableTextFilePath(trimmed, runId);
  const sourceText = filePath ? fs.readFileSync(filePath, 'utf8') : trimmed;
  return sourceText
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getJobRunningTimeoutSeconds() {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'JOB_RUNNING_TIMEOUT'").get();
    if (!row || row.value == null) return 900;
    const decrypted = decryptSetting(String(row.value));
    const parsed = Number.parseInt(decrypted, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 900;
  } catch (_) {
    return 900;
  }
}

function getMaxJobRunners() {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'MAX_JOB_RUNNERS'").get();
    if (!row || row.value == null) return 1;
    const decrypted = decryptSetting(String(row.value));
    const parsed = Number.parseInt(decrypted, 10);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return 1;
    }
    return Math.min(parsed, 16);
  } catch (_) {
    return 1;
  }
}

function fetchRunRecord(runId) {
  return db.prepare(`
    SELECT r.*, j.name AS job_name
    FROM runs r
    LEFT JOIN jobs j ON r.job_id = j.id
    WHERE r.id = ?
  `).get(runId);
}

function getNextTaskForRun(runId) {
  const run = fetchRunRecord(runId);
  if (!run) return { run: null, task: null, totalTasks: 0 };
  const allTasks = fetchJobTasks(run.job_id);
  if (allTasks.length === 0) {
    return { run, task: null, totalTasks: 0 };
  }
  let nextIndex = 0;
  if (run.last_task_executed_id) {
    const lastTaskIndex = allTasks.findIndex((task) => task.id === run.last_task_executed_id);
    nextIndex = lastTaskIndex >= 0 ? lastTaskIndex + 1 : 0;
  }
  return {
    run,
    task: allTasks[nextIndex] || null,
    totalTasks: allTasks.length,
  };
}

// Recover interrupted runs on server boot
function recoverInterruptedRuns() {
  console.log('[Recovery] Checking for interrupted runs...');
  
  // Find runs that were started or running when server stopped
  const interruptedRuns = db.prepare(`
    SELECT id, job_id, status, last_task_executed_id, waiting_on_run_id
    FROM runs 
    WHERE status IN ('started', 'running')
    ORDER BY id ASC
  `).all();
  
  if (interruptedRuns.length === 0) {
    console.log('[Recovery] No interrupted runs found.');
    return;
  }
  
  console.log(`[Recovery] Found ${interruptedRuns.length} interrupted run(s). Rebuilding task queue...`);
  
  interruptedRuns.forEach(run => {
    try {
      const { task } = getNextTaskForRun(run.id);
      if (!task && !run.waiting_on_run_id) {
        const now = Math.floor(Date.now() / 1000);
        db.prepare(`
          UPDATE runs
          SET status = 'finished',
              end_datetime = ?,
              modified_date = ?
          WHERE id = ?
        `).run(now, now, run.id);
        console.log(`[Recovery] Run #${run.id} had no remaining work, marked as finished`);
        notifyRunCompletion(run.id, 'finished');
        return;
      }

      if (run.waiting_on_run_id) {
        db.prepare(`
          UPDATE runs
          SET status = 'started',
              modified_date = ?
          WHERE id = ?
        `).run(nowEpoch(), run.id);
        console.log(`[Recovery] Run #${run.id} is waiting on child run #${run.waiting_on_run_id}`);
        return;
      }

      db.prepare(`
        UPDATE runs
        SET status = 'started',
            modified_date = ?
        WHERE id = ?
      `).run(nowEpoch(), run.id);
      enqueueRun(run.id, { source: 'recovery' });
      console.log(`[Recovery] Re-enqueued run #${run.id}`);
    } catch (error) {
      console.error(`[Recovery] Error recovering run #${run.id}:`, error);
    }
  });
  
  console.log(`[Recovery] Run queue rebuilt with ${runQueue.length} run(s) from interrupted work.`);
}

// Get queue status
function getQueueStatus() {
  return {
    totalRuns: runQueue.length,
    activeRunners: activeRunProcessors,
    maxRunners: getMaxJobRunners(),
    runs: runQueue.map(item => {
      const run = fetchRunRecord(item.runId);
      return {
        runId: item.runId,
        jobId: run?.job_id || null,
        jobName: run?.job_name || null,
        status: run?.status || 'unknown',
        enqueuedAt: item.enqueuedAt,
        source: item.source
      };
    })
  };
}

// Helper function to send run completion email
async function notifyRunCompletion(runId, status) {
  try {
    const run = db.prepare(`
      SELECT r.id, r.job_id, r.scheduled_time, r.repeat_enabled, r.repeat_value, r.repeat_unit,
             r.additional_notification_recipients,
             j.name as job_name, j.owner, j.email_failures_only, u.email as owner_email
      FROM runs r
      LEFT JOIN jobs j ON r.job_id = j.id
      LEFT JOIN users u ON j.owner = u.id
      WHERE r.id = ?
    `).get(runId);
    
    if (run && run.owner_email) {
      if (status === 'finished' && run.email_failures_only === 1) {
        const logMessage = `[Email] Skipping success notification for run #${runId} (failure-only enabled)`;
        console.log(logMessage);
        writeToRunLog(runId, `\n${logMessage}`);
      } else {
        await sendRunCompletionEmail(runId, run.job_name, status, run.owner_email, run.additional_notification_recipients);
      }
    } else {
      console.log(`[Email] No owner email found for run #${runId}`);
    }
    
    // Check if run should repeat (finished or error; skip aborted)
    if (status !== 'aborted' && run && run.repeat_enabled === 1) {
      scheduleRepeatRun(run);
    }
  } catch (error) {
    console.error(`[Email] Error sending notification for run #${runId}:`, error);
  }
}

// Schedule a repeat run based on the completed run's settings
function scheduleRepeatRun(run) {
  try {
    const now = Math.floor(Date.now() / 1000);
    const baseTime = run.scheduled_time || run.start_datetime || now;
    
    // Calculate next run time based on repeat settings
    let deltaSeconds = 0;
    switch (run.repeat_unit) {
      case 'minutes':
        deltaSeconds = run.repeat_value * 60;
        break;
      case 'hours':
        deltaSeconds = run.repeat_value * 3600;
        break;
      case 'days':
        deltaSeconds = run.repeat_value * 86400;
        break;
      case 'weeks':
        deltaSeconds = run.repeat_value * 604800;
        break;
      default:
        console.error(`[Repeat] Unknown repeat unit: ${run.repeat_unit}`);
        return;
    }
    
    const nextScheduledTime = baseTime + deltaSeconds;
    const nextScheduledDate = new Date(nextScheduledTime * 1000).toLocaleString();
    
    // Create the new scheduled run
    const stmt = db.prepare(`
      INSERT INTO runs (job_id, scheduled_time, status, repeat_enabled, repeat_value, repeat_unit, additional_notification_recipients, created_date, modified_date, modified_by)
      VALUES (?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?)
    `);
    
    // Get the owner of the job to use as modified_by
    const job = db.prepare('SELECT owner FROM jobs WHERE id = ?').get(run.job_id);
    const owner = job ? job.owner : 1; // Fallback to admin if not found
    
    const info = stmt.run(
      run.job_id,
      nextScheduledTime,
      run.repeat_enabled,
      run.repeat_value,
      run.repeat_unit,
      run.additional_notification_recipients || '',
      now,
      now,
      owner
    );
    
    const logMessage = `[Repeat] Run #${run.id} completed. Next run scheduled for ${nextScheduledDate} (Run #${info.lastInsertRowid})`;
    console.log(logMessage);
    
    // Also log this in the completed run's log file
    writeToRunLog(run.id, `\n${logMessage}`);
    
  } catch (error) {
    console.error(`[Repeat] Error scheduling repeat run for run #${run.id}:`, error);
  }
}

// Process scheduled runs
function processScheduledRuns() {
  const now = Math.floor(Date.now() / 1000);
  
  // Find runs that are scheduled and ready to start
  const readyRuns = db.prepare(`
    SELECT id, job_id, scheduled_time 
    FROM runs 
    WHERE status = 'scheduled' 
    AND scheduled_time <= ?
  `).all(now);
  
  readyRuns.forEach(run => {
    try {
      const tasks = fetchJobTasks(run.job_id);
      if (tasks.length === 0) {
        db.prepare(`
          UPDATE runs
          SET status = 'finished',
              end_datetime = ?,
              modified_date = ?
          WHERE id = ?
        `).run(now, now, run.id);
        console.log(`[Scheduler] Run #${run.id} has no tasks, marked as finished`);
        notifyRunCompletion(run.id, 'finished');
        return;
      }
      db.prepare(`
        UPDATE runs
        SET status = 'started',
            modified_date = ?
        WHERE id = ?
      `).run(now, run.id);
      enqueueRun(run.id, { source: 'scheduled' });
      console.log(`[Scheduler] Enqueued run #${run.id}`);
    } catch (error) {
      console.error(`[Scheduler] Error processing run #${run.id}:`, error);
    }
  });
}

function processWaitingRuns() {
  const now = nowEpoch();
  const timeoutSeconds = getJobRunningTimeoutSeconds();
  const waitingRuns = db.prepare(`
    SELECT id, waiting_on_run_id, waiting_started_at, waiting_task_id, waiting_fail_on_child_error, status
    FROM runs
    WHERE waiting_on_run_id IS NOT NULL
      AND status IN ('started', 'running')
    ORDER BY id ASC
  `).all();

  waitingRuns.forEach((parentRun) => {
    const childRun = fetchRunRecord(parentRun.waiting_on_run_id);
    const waitedSeconds = Math.max(0, now - Number(parentRun.waiting_started_at || now));

    if (!childRun) {
      failRun({ runId: parentRun.id, id: parentRun.waiting_task_id }, `Waiting child run #${parentRun.waiting_on_run_id} was not found`);
      return;
    }

    if (['scheduled', 'started', 'running'].includes(childRun.status)) {
      if (waitedSeconds < timeoutSeconds) {
        return;
      }
      db.prepare(`
        UPDATE runs
        SET waiting_on_run_id = NULL,
            waiting_started_at = NULL,
            waiting_task_id = NULL,
            waiting_fail_on_child_error = 1,
            modified_date = ?
        WHERE id = ?
      `).run(now, parentRun.id);
      failRun(
        { runId: parentRun.id, id: parentRun.waiting_task_id },
        `Child run #${childRun.id} did not complete within ${timeoutSeconds} seconds`
      );
      return;
    }

    const waitingTask = parentRun.waiting_task_id
      ? db.prepare('SELECT id, name FROM tasks WHERE id = ?').get(parentRun.waiting_task_id)
      : null;
    const taskState = parentRun.waiting_task_id ? loadTaskState(parentRun.id, parentRun.waiting_task_id) : null;
    const childSucceeded = childRun.status === 'finished';
    const failOnChildError = Number(parentRun.waiting_fail_on_child_error ?? 1) !== 0;

    if (!childSucceeded && failOnChildError) {
      db.prepare(`
        UPDATE runs
        SET waiting_on_run_id = NULL,
            waiting_started_at = NULL,
            waiting_task_id = NULL,
            waiting_fail_on_child_error = 1,
            modified_date = ?
        WHERE id = ?
      `).run(now, parentRun.id);
      failRun(
        { runId: parentRun.id, id: parentRun.waiting_task_id || 0 },
        `Child run #${childRun.id} finished with status ${childRun.status}`
      );
      return;
    }

    if (taskState && Number.isInteger(taskState.currentIndex)) {
      const nextIndex = taskState.currentIndex + 1;
      storeTaskState(parentRun.id, parentRun.waiting_task_id, {
        ...taskState,
        currentIndex: nextIndex,
      });
      writeToRunLog(parentRun.id, `[Run Job] Child run #${childRun.id} completed with status ${childRun.status}; resuming item ${nextIndex + 1}/${taskState.total || '?'}`);
    } else if (waitingTask) {
      const output = JSON.stringify({
        childRunId: childRun.id,
        childStatus: childRun.status
      }, null, 2);
      recordTaskOutput(parentRun.id, waitingTask, { text: output, file: null });
      updateLastTaskExecuted(parentRun.id, waitingTask.id);
      writeToRunLog(parentRun.id, `[Run Job] Child run #${childRun.id} completed with status ${childRun.status}; resuming parent run`);
    }

    db.prepare(`
      UPDATE runs
      SET status = 'started',
          waiting_on_run_id = NULL,
          waiting_started_at = NULL,
          waiting_task_id = NULL,
          waiting_fail_on_child_error = 1,
          modified_date = ?
      WHERE id = ?
    `).run(now, parentRun.id);
    enqueueRun(parentRun.id, { source: 'child-complete' });
  });
}

// Start the scheduler - runs every minute
function startScheduler() {
  console.log('[Scheduler] Starting run scheduler...');
  
  // First, recover any interrupted runs from server crash
  recoverInterruptedRuns();
  
  // Run scheduled runs check immediately on start
  processScheduledRuns();
  processWaitingRuns();
  
  // Then run every 10 seconds
  setInterval(() => {
    processScheduledRuns();
  }, 10000); // 10000ms = 10 seconds
  
  setInterval(() => {
    processWaitingRuns();
  }, 5000);

  // Start run runner - processes runs from queue
  setInterval(() => {
    processRunQueue();
  }, 5000); // Check every 5 seconds
}

function dequeueNextRunnableRun() {
  const queueLength = runQueue.length;
  for (let i = 0; i < queueLength; i += 1) {
    const queuedRun = runQueue.shift();
    if (!queuedRun) {
      return null;
    }
    if (activeRunIds.has(queuedRun.runId)) {
      runQueue.push(queuedRun);
      continue;
    }
    return queuedRun;
  }
  return null;
}

async function processQueuedRun(queuedRun) {
  const run = fetchRunRecord(queuedRun.runId);
  try {
    if (!run) {
      console.error(`[Runner] Run #${queuedRun.runId} not found. Skipping.`);
      return;
    }

    if (run.status === 'aborted') {
      console.log(`[Runner] Run #${queuedRun.runId} was aborted. Dropping queued execution.`);
      return;
    }

    if (run.waiting_on_run_id) {
      console.log(`[Runner] Run #${run.id} is waiting on child run #${run.waiting_on_run_id}. Skipping queued execution.`);
      return;
    }

    const now = nowEpoch();
    db.prepare(`
      UPDATE runs
      SET status = 'running',
          start_datetime = COALESCE(start_datetime, ?),
          modified_date = ?
      WHERE id = ?
    `).run(now, now, run.id);
    createRunLogStream(run.id, run.job_name || 'Unknown');

    const { task, totalTasks } = getNextTaskForRun(run.id);
    if (!task) {
      db.prepare(`
        UPDATE runs
        SET status = 'finished',
            end_datetime = ?,
            modified_date = ?
        WHERE id = ?
      `).run(now, now, run.id);
      console.log(`[Runner] Run #${run.id} completed successfully`);
      await closeRunLogStream(run.id);
      notifyRunCompletion(run.id, 'finished');
      return;
    }

    const runnableTask = {
      ...task,
      runId: run.id,
      jobId: run.job_id,
      jobName: run.job_name,
      totalTasks,
      current_retry_count: 0,
    };

    console.log(`[Runner] Processing task #${runnableTask.id} (${runnableTask.name}) for run #${run.id} (job ${run.job_name})`);

    if (!runnableTask.engine_id) {
      console.error(`[Runner] Task #${runnableTask.id} has no engine assigned`);
      updateLastTaskExecuted(run.id, runnableTask.id);
      db.prepare(`UPDATE runs SET status = 'started', modified_date = ? WHERE id = ?`).run(nowEpoch(), run.id);
      enqueueRun(run.id, { source: 'next-task', allowIfActive: true });
      return;
    }

    if (!runnableTask.engine_spawn || runnableTask.engine_spawn.trim() === '') {
      console.log(`[Runner] Engine '${runnableTask.engine_name}' (ID: ${runnableTask.engine_id}) has no spawn information. Task #${runnableTask.id} execution skipped.`);
      updateLastTaskExecuted(run.id, runnableTask.id);
      db.prepare(`UPDATE runs SET status = 'started', modified_date = ? WHERE id = ?`).run(nowEpoch(), run.id);
      enqueueRun(run.id, { source: 'next-task', allowIfActive: true });
      return;
    }

    const result = await executeTask(runnableTask);
    if (!result.success) {
      console.log(`[Runner] Run #${run.id} failed due to task #${runnableTask.id} error`);
      return;
    }

    if (result.waiting) {
      db.prepare(`
        UPDATE runs
        SET status = 'started',
            waiting_on_run_id = ?,
            waiting_started_at = ?,
            waiting_task_id = ?,
            waiting_fail_on_child_error = ?,
            modified_date = ?
        WHERE id = ?
      `).run(result.childRunId, now, runnableTask.id, result.failIfChildFails === false ? 0 : 1, now, run.id);
      writeToRunLog(run.id, `[Run Job] Waiting on child run #${result.childRunId}`);
      return;
    }

    updateLastTaskExecuted(run.id, runnableTask.id);
    const { task: nextTask } = getNextTaskForRun(run.id);
    if (nextTask) {
      db.prepare(`UPDATE runs SET status = 'started', modified_date = ? WHERE id = ?`).run(nowEpoch(), run.id);
      enqueueRun(run.id, { source: 'next-task', allowIfActive: true });
      return;
    }

    const endTime = nowEpoch();
    db.prepare(`
      UPDATE runs
      SET status = 'finished',
          end_datetime = ?,
          modified_date = ?
      WHERE id = ?
    `).run(endTime, endTime, run.id);
    console.log(`[Runner] Run #${run.id} completed successfully`);
    await closeRunLogStream(run.id);
    notifyRunCompletion(run.id, 'finished');
  } catch (error) {
    console.error('[Runner] Error processing run:', error);
  }
}

// Process runs from the queue
function processRunQueue() {
  const maxRunners = getMaxJobRunners();
  while (activeRunProcessors < maxRunners && runQueue.length > 0) {
    const queuedRun = dequeueNextRunnableRun();
    if (!queuedRun) {
      return;
    }
    activeRunProcessors += 1;
    activeRunIds.add(queuedRun.runId);

    void processQueuedRun(queuedRun)
      .catch((error) => {
        console.error(`[Runner] Unhandled error processing run #${queuedRun.runId}:`, error);
      })
      .finally(() => {
        activeRunIds.delete(queuedRun.runId);
        activeRunProcessors = Math.max(0, activeRunProcessors - 1);
        setImmediate(processRunQueue);
      });
  }
}

// Create log stream for a run
function createRunLogStream(runId, jobName) {
  if (runLogStreams.has(runId)) {
    return; // Already exists
  }
  
  const logFile = path.join(LOGS_DIR, `run_${runId}.log`);
  const stream = fs.createWriteStream(logFile, { flags: 'a' });
  
  // Write header
  const timestamp = formatRunLogTimestamp();
  stream.write(`\n${'='.repeat(80)}\n`);
  stream.write(`[${timestamp}] Run #${runId} - Job: ${jobName}\n`);
  stream.write(`[${timestamp}] Started: ${timestamp}\n`);
  stream.write(`${'='.repeat(80)}\n\n`);
  
  runLogStreams.set(runId, stream);
  console.log(`[Logs] Created log file for run #${runId}: ${logFile}`);
}

// Write to run log
function writeToRunLog(runId, message) {
  const stream = runLogStreams.get(runId);
  if (stream && !stream.destroyed) {
    stream.write(formatRunLogMessage(message));
  }
}

// Close log stream for a run
function closeRunLogStream(runId) {
  return new Promise((resolve) => {
    const stream = runLogStreams.get(runId);
    if (stream && !stream.destroyed) {
      const timestamp = formatRunLogTimestamp();
      stream.write(`\n${'='.repeat(80)}\n`);
      stream.write(`[${timestamp}] Run #${runId} completed at: ${timestamp}\n`);
      stream.write(`${'='.repeat(80)}\n`);
      stream.end(() => {
        runLogStreams.delete(runId);
        console.log(`[Logs] Closed log file for run #${runId}`);
        
        // Get sync delay from settings table, default to 300ms
        let syncDelay = 300;
        try {
          const setting = db.prepare("SELECT value FROM settings WHERE key = 'LOG_SYNC_DELAY'").get();
          if (setting && setting.value) {
            syncDelay = parseInt(setting.value, 10) || 300;
          }
        } catch (error) {
          console.log('[Logs] Could not read LOG_SYNC_DELAY setting, using default 300ms');
        }
        
        // Wait for file system to fully write and sync the file
        setTimeout(resolve, syncDelay);
      });
    } else {
      resolve();
    }
  });
}

// Substitute macro tags like {MACRO_NAME} with values from settings
function substituteMacros(text, runId = null, runtimeContext = {}) {
  if (!text || typeof text !== 'string') {
    return text;
  }
  
  // Find all macro tags in the format {MACRO_NAME}
  const macroRegex = /\{([A-Z0-9_]+)\}/g;
  let result = text;
  let match;
  
  while ((match = macroRegex.exec(text)) !== null) {
    const macroName = match[1];
    const macroTag = match[0]; // Full match including braces

    if (
      macroName === 'TASK_OUTPUT'
      || macroName === 'TASK_FILE'
      || macroName === 'ITEM'
      || macroName === 'ITEM_INDEX'
      || macroName === 'RUN_TEMP_DIR'
      || macroName === 'ETC_DIR'
      || Object.prototype.hasOwnProperty.call(runtimeContext.runInputs || {}, macroName)
    ) {
      continue;
    }
    
    try {
      // Look up the macro value in settings
      const setting = db.prepare('SELECT value FROM settings WHERE key = ?').get(macroName);
      
      if (setting && setting.value) {
        // Decrypt the setting value before substitution
        const decryptedValue = decryptSetting(setting.value);
        
        // Replace the macro tag with the decrypted value
        result = result.replace(macroTag, decryptedValue);
        console.log(`[Macros] Substituted {${macroName}} with decrypted value from settings`);
      } else {
        console.warn(`[Macros] Warning: Macro {${macroName}} not found in settings, leaving as-is`);
      }
    } catch (error) {
      console.error(`[Macros] Error looking up {${macroName}}:`, error.message);
    }
  }

  return substituteRuntimeOutputMacros(result, runId, runtimeContext);
}

function fetchJobTasks(jobId) {
  return db.prepare(`
    SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
           t.qualifier_type, t.qualifier_source, t.input_mapping,
           e.name as engine_name, e.spawn as engine_spawn
    FROM tasks t
    LEFT JOIN engines e ON t.engine_id = e.id
    WHERE t.job_id = ?
    ORDER BY t.task_order ASC
  `).all(jobId);
}

function getRunOwnerId(runId) {
  if (!runId) return null;
  const row = db.prepare(`
    SELECT j.owner
    FROM runs r
    JOIN jobs j ON r.job_id = j.id
    WHERE r.id = ?
  `).get(runId);
  return row && row.owner ? row.owner : null;
}

function getRunExecutorUserId(runId) {
  if (!runId) return null;
  const row = db.prepare(`
    SELECT modified_by
    FROM runs
    WHERE id = ?
  `).get(runId);
  return row && row.modified_by ? row.modified_by : null;
}

async function failRun(task, errorMsg, options = {}) {
  const now = nowEpoch();
  writeToRunLog(task.runId, `\nTask #${task.id} FAILED: ${errorMsg}\n`);
  if (task.id) {
    clearTaskState(task.runId, task.id);
  }
  db.prepare(`
    UPDATE runs
    SET status = 'error',
        end_datetime = ?,
        result = ?,
        waiting_on_run_id = NULL,
        waiting_started_at = NULL,
        waiting_task_id = NULL,
        waiting_fail_on_child_error = 1,
        modified_date = ?
    WHERE id = ?
  `).run(now, errorMsg, now, task.runId);

  await closeRunLogStream(task.runId);
  if (options.notify !== false) {
    notifyRunCompletion(task.runId, 'error');
  }
  if (options.clearQueue !== false) {
    clearQueuedRun(task.runId);
  }
}

function resolveTaskOutputPath(task) {
  if (!task.output_to || typeof task.output_to !== 'string' || !task.output_to.trim()) {
    return null;
  }
  const rawOutput = task.output_to.trim();
  if (path.isAbsolute(rawOutput)) {
    throw new Error('Absolute output paths are not allowed. Use a path relative to the run temp directory.');
  }
  const routedOutput = routePathToRunTemp(rawOutput, task.runId);
  let resolvedOutputPath;
  if (path.isAbsolute(routedOutput)) {
    throw new Error('Absolute output paths are not allowed. Use a path relative to the run temp directory.');
  }
  if (!path.dirname(routedOutput) || path.dirname(routedOutput) === '.') {
    resolvedOutputPath = path.join(getRunTempDir(task.runId), routedOutput);
  } else {
    resolvedOutputPath = path.resolve(getRunTempDir(task.runId), routedOutput);
  }
  const runTempDir = getRunTempDir(task.runId);
  const relativeToRunTemp = path.relative(runTempDir, resolvedOutputPath);
  if (relativeToRunTemp.startsWith('..') || path.isAbsolute(relativeToRunTemp)) {
    throw new Error('Output path must stay within the run temp directory.');
  }
  const parentDir = path.dirname(resolvedOutputPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  return resolvedOutputPath;
}

function parseTaskArguments(task, runtimeContext = {}) {
  let args = [];
  if (!task.parameters) {
    return args;
  }
  const substitutedParams = substituteMacros(task.parameters, task.runId, runtimeContext);
  try {
    const params = JSON.parse(substitutedParams);
    if (Array.isArray(params)) {
      args = params.map((value) => String(value));
    } else if (typeof params === 'string') {
      args = params.split(' ').filter((value) => value.length > 0);
    }
  } catch (_) {
    args = substitutedParams.split(' ').filter((value) => value.length > 0);
  }
  return args;
}

async function executeDatabaseQueryAttempt(task, runtimeContext = {}) {
  const { executeDatabaseQuery } = require('./database-query-executor');
  writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
  writeToRunLog(task.runId, 'Engine: Database Query');
  writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);

  const substitutedParams = substituteMacros(task.parameters, task.runId, runtimeContext);
  const query = JSON.parse(substitutedParams);
  writeToRunLog(task.runId, `Query: ${formatRedactedTaskInput(query)}\n`);

  query.userId = query.userId || getRunOwnerId(task.runId);
  const result = executeDatabaseQuery(query, { runId: task.runId, runTempDir: getRunTempDir(task.runId) });
  const output = JSON.stringify(result, null, 2);
  let resolvedTaskFile = null;

  if (result.operation === 'select') {
    writeToRunLog(task.runId, `\nRows returned: ${result.rowCount}\n`);
    if (result.rowCount > 0) {
      const data = result.data;
      const headers = Object.keys(data[0]);
      const escapeCsvValue = (value) => {
        if (value === null || value === undefined) return '';
        const stringValue = String(value);
        if (stringValue.includes(',') || stringValue.includes('\n') || stringValue.includes('"')) {
          return `"${stringValue.replace(/"/g, '""')}"`;
        }
        return stringValue;
      };
      const csv = [
        headers.map((header) => escapeCsvValue(header)).join(','),
        ...data.map((row) => headers.map((header) => escapeCsvValue(row[header])).join(','))
      ].join('\n');
      writeToRunLog(task.runId, `\nData (CSV format):\n${csv}\n`);
      resolvedTaskFile = resolveTaskOutputPath(task);
      if (resolvedTaskFile) {
        fs.writeFileSync(resolvedTaskFile, csv, 'utf8');
        writeToRunLog(task.runId, `\nData written to file: ${resolvedTaskFile}\n`);
      }
    }
  } else if (result.operation === 'insert') {
    writeToRunLog(task.runId, `\nInserted row with ID: ${result.insertId}\n`);
  } else if (result.operation === 'update') {
    writeToRunLog(task.runId, `Updated ${result.changes} row(s)\n`);
  } else if (result.operation === 'delete') {
    writeToRunLog(task.runId, `Deleted ${result.changes} row(s)\n`);
  } else if (result.operation === 'upload') {
    writeToRunLog(task.runId, `Uploaded ${result.rowsInserted} row(s)\n`);
  }

  writeToRunLog(task.runId, `\nTask #${task.id} completed successfully\n`);
  recordTaskOutput(task.runId, task, { text: output, file: resolvedTaskFile });
  return { success: true, stdout: output, stderr: '', exitCode: 0 };
}

function executeSpawnAttempt(task, runtimeContext = {}) {
  return new Promise((resolve, reject) => {
    const args = parseTaskArguments(task, runtimeContext);
    const spawnCommand = task.engine_spawn.includes(path.sep)
      ? path.resolve(__dirname, task.engine_spawn)
      : task.engine_spawn;
    writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
    writeToRunLog(task.runId, `Command: ${task.engine_spawn} ${args.map(() => '[some text]').join(' ')}`);
    writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);

    const resolvedOutputPath = resolveTaskOutputPath(task);
    if (resolvedOutputPath) {
      writeToRunLog(task.runId, `[Runner] Output will be written to: ${resolvedOutputPath}`);
    }

    const child = spawn(spawnCommand, args, {
      cwd: getRunTempDir(task.runId),
      env: {
        ...process.env,
        PERCEPTOR_RUN_ID: task.runId.toString(),
        PERCEPTOR_TASK_ID: task.id.toString(),
        PERCEPTOR_JOB_NAME: task.jobName || 'unknown',
        PERCEPTOR_DB_PATH: path.join(__dirname, 'perceptor.db'),
        PERCEPTOR_RUN_TEMP_DIR: getRunTempDir(task.runId),
        PERCEPTOR_ETC_DIR: getEtcDirAbsolute(),
        PERCEPTOR_ITEM: runtimeContext.item != null ? String(runtimeContext.item) : '',
        PERCEPTOR_ITEM_INDEX: runtimeContext.itemIndex != null ? String(runtimeContext.itemIndex) : '',
      }
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    child.stdout.on('data', (data) => {
      const output = data.toString();
      stdout += output;
      writeToRunLog(task.runId, output.trim());
      if (resolvedOutputPath) {
        fs.appendFileSync(resolvedOutputPath, output);
      }
    });

    child.stderr.on('data', (data) => {
      const output = data.toString();
      stderr += output;
      writeToRunLog(task.runId, `ERROR: ${output.trim()}`);
      if (resolvedOutputPath) {
        fs.appendFileSync(resolvedOutputPath, output);
      }
    });

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        writeToRunLog(task.runId, `\nTask #${task.id} completed successfully (exit code: 0)\n`);
        recordTaskOutput(task.runId, task, { text: stdout, file: resolvedOutputPath });
        resolve({ success: true, stdout, stderr, exitCode: code });
      } else {
        resolve({ success: false, stdout, stderr, exitCode: code });
      }
    });
  });
}

async function executeRunJobAttempt(task, runtimeContext = {}) {
  writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
  writeToRunLog(task.runId, 'Engine: Run Job');
  writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);

  const substitutedParams = substituteMacros(task.parameters || '', task.runId, runtimeContext);
  let parsed = {};
  if (substitutedParams.trim()) {
    parsed = JSON.parse(substitutedParams);
  }
  if (typeof parsed !== 'object' || parsed == null || Array.isArray(parsed)) {
    parsed = { jobId: parsed };
  }

  const targetJobId = Number(parsed.jobId);
  if (!targetJobId) {
    throw new Error('Run Job parameters must include a valid jobId');
  }

  const childJob = db.prepare(`
    SELECT id, name, owner, additional_notification_recipients
    FROM jobs
    WHERE id = ?
  `).get(targetJobId);
  if (!childJob) {
    throw new Error(`Target job ${targetJobId} was not found`);
  }

  const executorUserId = getRunExecutorUserId(task.runId);
  if (!canExecuteJob(executorUserId, targetJobId)) {
    throw new Error(`Run Job target ${targetJobId} is not allowed for the parent run executor`);
  }

  const inputMapping = parseTaskInputMapping(task, task.runId, runtimeContext);
  const timestamp = nowEpoch();
  const runInsert = db.prepare(`
    INSERT INTO runs (
      job_id, scheduled_time, status, additional_notification_recipients,
      created_date, modified_date, modified_by, parent_run_id, parent_task_id
    ) VALUES (?, 0, 'started', ?, ?, ?, ?, ?, ?)
  `).run(
    targetJobId,
    childJob.additional_notification_recipients || '',
    timestamp,
    timestamp,
    executorUserId || childJob.owner || 1,
    task.runId,
    task.id
  );

  const childRun = { id: runInsert.lastInsertRowid };
  storeRunInputs(childRun.id, inputMapping);
  enqueueRun(childRun.id, { source: 'child-run' });
  writeToRunLog(task.runId, `[Run Job] Triggered child run #${childRun.id} for job "${childJob.name}"`);
  return {
    success: true,
    waiting: true,
    childRunId: childRun.id,
    childJobId: childJob.id,
    childJobName: childJob.name,
    inputMapping,
    failIfChildFails: parsed.failIfChildFails !== false
  };
}

async function executeHttpRequestAttempt(task, runtimeContext = {}) {
  const { executeHttpRequest, writeHttpResponseToFile } = require('./http-request-executor');
  writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
  writeToRunLog(task.runId, 'Engine: HTTP Request');
  writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);

  const substitutedParams = substituteMacros(task.parameters || '', task.runId, runtimeContext);
  let parsed = {};
  if (substitutedParams.trim()) {
    parsed = JSON.parse(substitutedParams);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('HTTP Request parameters must be a JSON object');
  }

  const method = String(parsed.method || 'GET').trim().toUpperCase();
  const url = String(parsed.url || '').trim();
  if (!url) {
    throw new Error('HTTP Request parameters must include a URL');
  }

  const result = await executeHttpRequest({
    method,
    url,
    headers: parsed.headers,
    body: Object.prototype.hasOwnProperty.call(parsed, 'body') ? parsed.body : undefined,
    timeoutSeconds: parsed.timeoutSeconds,
    responseFormat: parsed.responseFormat,
    failOnNon2xx: parsed.failOnNon2xx !== false,
    trustCaCertificate: parsed.trustCaCertificate === true,
  });

  writeToRunLog(task.runId, `Request: ${result.request.method} [some text]`);
  if (Object.keys(result.request.redactedHeaders || {}).length > 0) {
    writeToRunLog(task.runId, `Headers: ${formatRedactedTaskInput(result.request.redactedHeaders)}`);
  }
  if (result.request.bodyPreview) {
    writeToRunLog(task.runId, 'Payload:\n[some text]');
  }
  writeToRunLog(task.runId, `Response: ${result.response.status} ${result.response.statusText} (${result.response.elapsedMs}ms)`);

  const resolvedOutputPath = resolveTaskOutputPath(task);
  if (resolvedOutputPath) {
    writeHttpResponseToFile(resolvedOutputPath, result.response.formattedBody || result.response.bodyText || '');
    writeToRunLog(task.runId, `Response written to file: ${resolvedOutputPath}`);
  }

  if (!result.success) {
    return {
      success: false,
      stdout: result.response.bodyText || '',
      stderr: `HTTP ${result.response.status} ${result.response.statusText}`,
      exitCode: result.response.status,
    };
  }

  const outputText = result.response.formattedBody || result.response.bodyText || '';
  recordTaskOutput(task.runId, task, { text: outputText, file: resolvedOutputPath });
  writeToRunLog(task.runId, `\nTask #${task.id} completed successfully\n`);
  return {
    success: true,
    stdout: outputText,
    stderr: '',
    exitCode: 0,
  };
}

async function executeTaskAttempt(task, runtimeContext = {}) {
  if (task.engine_name === 'Database Query') {
    return executeDatabaseQueryAttempt(task, runtimeContext);
  }
  if (task.engine_name === 'Run Job' || task.engine_spawn === '__run_job__') {
    return executeRunJobAttempt(task, runtimeContext);
  }
  if (task.engine_name === 'HTTP Request' || task.engine_spawn === '__http_request__') {
    return executeHttpRequestAttempt(task, runtimeContext);
  }
  return executeSpawnAttempt(task, runtimeContext);
}

async function executeSingleTask(task, runtimeContext = {}, options = {}) {
  const maxRetries = Number(task.max_retries || 0);
  let attempt = 0;

  while (attempt <= maxRetries) {
    try {
      if (attempt > 0) {
        writeToRunLog(task.runId, `Retrying task (attempt ${attempt + 1}/${maxRetries + 1})...\n`);
      }
      const result = await executeTaskAttempt(task, runtimeContext);
      if (result.waiting) {
        return result;
      }
      if (result.success) {
        return result;
      }
      const errorMsg = result.stderr
        ? `Task #${task.id} failed with exit code ${result.exitCode}\n${result.stderr}`
        : `Task #${task.id} failed with exit code ${result.exitCode}`;
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(5000);
        continue;
      }
      await failRun(task, errorMsg, {
        notify: options.notifyOnFailure !== false,
        clearQueue: options.clearQueueOnFailure !== false,
      });
      return { success: false, error: errorMsg };
    } catch (error) {
      const errorMsg = error.message || 'Unknown error';
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(5000);
        continue;
      }
      await failRun(task, `Task #${task.id} failed before execution: ${errorMsg}`, {
        notify: options.notifyOnFailure !== false,
        clearQueue: options.clearQueueOnFailure !== false,
      });
      return { success: false, error: errorMsg };
    }
  }

}

async function executeTask(task, options = {}) {
  const qualifierType = String(task.qualifier_type || 'none').trim() || 'none';
  if (qualifierType !== 'for_each_item') {
    return executeSingleTask(task, { runInputs: getRunInputsMap(task.runId) }, options);
  }

  const runInputs = getRunInputsMap(task.runId);
  const isRunJobTask = task.engine_name === 'Run Job' || task.engine_spawn === '__run_job__';
  let taskState = loadTaskState(task.runId, task.id);
  let items = Array.isArray(taskState?.items) ? taskState.items : null;

  if (!items) {
    items = resolveIterationItems(task.qualifier_source || '', task.runId, { runInputs });
    writeToRunLog(task.runId, `[Qualifier] Resolved ${items.length} item(s) from ${task.qualifier_source || '(empty source)'}`);
  }

  if (items.length === 0) {
    clearTaskState(task.runId, task.id);
    recordTaskOutput(task.runId, task, { text: '', file: null });
    return { success: true, stdout: '', stderr: '', exitCode: 0 };
  }

  let startIndex = Number.isInteger(taskState?.currentIndex) ? taskState.currentIndex : 0;
  if (isRunJobTask) {
    storeTaskState(task.runId, task.id, {
      items,
      total: items.length,
      currentIndex: startIndex,
    });
  }

  for (let index = startIndex; index < items.length; index += 1) {
    const item = items[index];
    writeToRunLog(task.runId, `[Qualifier] Iteration ${index + 1}/${items.length} using ITEM="${item}"`);
    const result = await executeSingleTask(task, {
      item,
      itemIndex: index,
      runInputs
    }, options);
    if (!result.success) {
      return result;
    }
    if (result.waiting) {
      if (isRunJobTask) {
        storeTaskState(task.runId, task.id, {
          items,
          total: items.length,
          currentIndex: index,
        });
      }
      return result;
    }
  }

  clearTaskState(task.runId, task.id);
  recordTaskOutput(task.runId, task, {
    text: items.join('\n'),
    file: null
  });
  return { success: true, stdout: items.join('\n'), stderr: '', exitCode: 0 };
}

// Update last_task_executed_id for crash recovery
function updateLastTaskExecuted(runId, taskId) {
  const now = Math.floor(Date.now() / 1000);
  const task = db.prepare('SELECT name FROM tasks WHERE id = ?').get(taskId);
  const taskName = task ? task.name : null;
  db.prepare(`
    UPDATE runs 
    SET last_task_executed_id = ?,
        last_task_name = ?,
        modified_date = ?
    WHERE id = ?
  `).run(taskId, taskName, now, runId);
}

module.exports = {
  startScheduler,
  getQueueStatus,
  runQueue,
  LOGS_DIR
};
