const db = require('./db');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sendRunCompletionEmail } = require('./emailer');

// Encryption configuration for settings
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'perceptor-secret-key-32-chars!!';
const ALGORITHM = 'aes-256-gcm';

// Decrypt encrypted setting values
function decryptSetting(text) {
  try {
    const parts = text.split(':');
    if (parts.length !== 3) {
      // Not encrypted format, return as-is
      return text;
    }
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedText = parts[2];
    const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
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

// In-memory task queue
const taskQueue = [];
let isProcessingTask = false;

// Map to store log streams for active runs
const runLogStreams = new Map();

function nowEpoch() {
  return Math.floor(Date.now() / 1000);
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

// Recover interrupted runs on server boot
function recoverInterruptedRuns() {
  console.log('[Recovery] Checking for interrupted runs...');
  
  // Find runs that were started or running when server stopped
  const interruptedRuns = db.prepare(`
    SELECT id, job_id, status, last_task_executed_id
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
      // Fetch job name
      const job = db.prepare('SELECT name FROM jobs WHERE id = ?').get(run.job_id);
      const jobName = job ? job.name : 'Unknown';
      
      // Fetch all tasks for this job, ordered by task_order
      const allTasks = db.prepare(`
        SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
               t.qualifier_type, t.qualifier_source, t.input_mapping,
               e.name as engine_name, e.spawn as engine_spawn
        FROM tasks t
        LEFT JOIN engines e ON t.engine_id = e.id
        WHERE t.job_id = ?
        ORDER BY t.task_order ASC
      `).all(run.job_id);
      
      let tasksToEnqueue = [];
      
      if (run.status === 'started') {
        // Run was started but no tasks executed yet - enqueue all tasks
        tasksToEnqueue = allTasks;
        console.log(`[Recovery] Run #${run.id} (status: started) - Enqueuing all ${allTasks.length} tasks`);
      } else if (run.status === 'running' && run.last_task_executed_id) {
        // Run was executing - enqueue tasks after the last executed one
        const lastTaskIndex = allTasks.findIndex(t => t.id === run.last_task_executed_id);
        if (lastTaskIndex >= 0 && lastTaskIndex < allTasks.length - 1) {
          tasksToEnqueue = allTasks.slice(lastTaskIndex + 1);
          console.log(`[Recovery] Run #${run.id} (status: running) - Last executed task ID: ${run.last_task_executed_id}, Enqueuing remaining ${tasksToEnqueue.length} tasks`);
        } else if (lastTaskIndex >= 0 && lastTaskIndex === allTasks.length - 1) {
          // All tasks were completed before crash - mark run as finished
          const now = Math.floor(Date.now() / 1000);
          db.prepare(`
            UPDATE runs 
            SET status = 'finished',
                end_datetime = ?,
                modified_date = ?
            WHERE id = ?
          `).run(now, now, run.id);
          console.log(`[Recovery] Run #${run.id} - All tasks were completed before crash, marked as finished`);
          notifyRunCompletion(run.id, 'finished');
          return; // Skip enqueueing since run is complete
        } else {
          console.log(`[Recovery] Run #${run.id} (status: running) - All tasks were completed before crash`);
        }
      }
      
      // If no tasks to enqueue, the run is already completed
      if (tasksToEnqueue.length === 0) {
        const now = Math.floor(Date.now() / 1000);
        db.prepare(`
          UPDATE runs 
          SET status = 'finished',
              end_datetime = ?,
              modified_date = ?
          WHERE id = ?
        `).run(now, now, run.id);
        console.log(`[Recovery] Run #${run.id} - No remaining tasks, marked as finished`);
        notifyRunCompletion(run.id, 'finished');
        return;
      }
      
      // Enqueue the tasks
      const totalTasks = allTasks.length;
      tasksToEnqueue.forEach(task => {
        taskQueue.push({
          id: task.id,
          runId: run.id,
          jobId: run.job_id,
          jobName: jobName,
          name: task.name,
          description: task.description,
          engine_id: task.engine_id,
          engine_name: task.engine_name,
          engine_spawn: task.engine_spawn,
          parameters: task.parameters,
          output_to: task.output_to,
          max_retries: task.max_retries,
          qualifier_type: task.qualifier_type,
          qualifier_source: task.qualifier_source,
          input_mapping: task.input_mapping,
          current_retry_count: 0,
          task_order: task.task_order,
          totalTasks: totalTasks,
          status: 'queued',
          enqueuedAt: Date.now()
        });
      });
      
    } catch (error) {
      console.error(`[Recovery] Error recovering run #${run.id}:`, error);
    }
  });
  
  console.log(`[Recovery] Task queue rebuilt with ${taskQueue.length} tasks from interrupted runs.`);
}

// Get queue status
function getQueueStatus() {
  return {
    totalTasks: taskQueue.length,
    tasks: taskQueue.map(t => ({
      id: t.id,
      runId: t.runId,
      jobId: t.jobId,
      taskName: t.name,
      status: t.status
    }))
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
      // Fetch job name
      const job = db.prepare('SELECT name FROM jobs WHERE id = ?').get(run.job_id);
      const jobName = job ? job.name : 'Unknown';
      
      // Fetch all tasks for this job, ordered by task_order
      const tasks = db.prepare(`
        SELECT t.id, t.name, t.description, t.engine_id, t.parameters, t.output_to, t.max_retries, t.task_order,
               t.qualifier_type, t.qualifier_source, t.input_mapping,
               e.name as engine_name, e.spawn as engine_spawn
        FROM tasks t
        LEFT JOIN engines e ON t.engine_id = e.id
        WHERE t.job_id = ?
        ORDER BY t.task_order ASC
      `).all(run.job_id);
      
      if (tasks.length > 0) {
        const totalTasks = tasks.length;
        // Enqueue tasks
        tasks.forEach(task => {
          taskQueue.push({
            id: task.id,
            runId: run.id,
            jobId: run.job_id,
            jobName: jobName,
            name: task.name,
            description: task.description,
            engine_id: task.engine_id,
            engine_name: task.engine_name,
            engine_spawn: task.engine_spawn,
            parameters: task.parameters,
            output_to: task.output_to,
            max_retries: task.max_retries,
            qualifier_type: task.qualifier_type,
            qualifier_source: task.qualifier_source,
            input_mapping: task.input_mapping,
            current_retry_count: 0,
            task_order: task.task_order,
            totalTasks: totalTasks,
            status: 'queued',
            enqueuedAt: Date.now()
          });
        });
        
        // Update run status to 'started' and set start_datetime
        db.prepare(`
          UPDATE runs 
          SET status = 'started', 
              start_datetime = ?,
              modified_date = ?
          WHERE id = ?
        `).run(now, now, run.id);
        
        console.log(`[Scheduler] Enqueued ${tasks.length} tasks for run #${run.id}`);
      }
    } catch (error) {
      console.error(`[Scheduler] Error processing run #${run.id}:`, error);
    }
  });
}

// Start the scheduler - runs every minute
function startScheduler() {
  console.log('[Scheduler] Starting task scheduler...');
  
  // First, recover any interrupted runs from server crash
  recoverInterruptedRuns();
  
  // Run scheduled runs check immediately on start
  processScheduledRuns();
  
  // Then run every 10 seconds
  setInterval(() => {
    processScheduledRuns();
  }, 10000); // 10000ms = 10 seconds
  
  // Start task runner - processes tasks from queue
  setInterval(() => {
    processTaskQueue();
  }, 5000); // Check every 5 seconds
}

// Process tasks from the queue
async function processTaskQueue() {
  // Prevent concurrent task processing
  if (isProcessingTask || taskQueue.length === 0) {
    return;
  }
  
  isProcessingTask = true;
  
  try {
    // Get the first task from the queue (FIFO)
    const task = taskQueue.shift();
    
    console.log(`[Runner] Processing task #${task.id} (${task.name}) for run #${task.runId} (job ${task.jobName})`);
    
    // Check current run status
    const run = db.prepare('SELECT status, start_datetime FROM runs WHERE id = ?').get(task.runId);
    
    if (!run) {
      console.error(`[Runner] Run #${task.runId} not found. Skipping task.`);
      isProcessingTask = false;
      return;
    }
    
    // Check if run was aborted - drop execution immediately
    if (run.status === 'aborted') {
      console.log(`[Runner] Run #${task.runId} was aborted. Dropping task #${task.id} execution.`);
      // Clear remaining tasks for this run from the queue
      for (let i = taskQueue.length - 1; i >= 0; i--) {
        if (taskQueue[i].runId === task.runId) {
          taskQueue.splice(i, 1);
        }
      }
      isProcessingTask = false;
      return;
    }
    
    // If run is 'started', change to 'running' and set start_datetime
    const now = Math.floor(Date.now() / 1000);
    if (run.status === 'started') {
      db.prepare(`
        UPDATE runs 
        SET status = 'running', 
            start_datetime = ?,
            modified_date = ?
        WHERE id = ?
      `).run(now, now, task.runId);
      console.log(`[Runner] Run #${task.runId} status changed to 'running'`);
      
      // Create log stream for this run
      createRunLogStream(task.runId, task.jobName);
    }
    
    // Check if task has engine information
    if (!task.engine_id) {
      console.error(`[Runner] Task #${task.id} has no engine assigned`);
      // Mark task as completed anyway
      updateLastTaskExecuted(task.runId, task.id);
      isProcessingTask = false;
      return;
    }
    
    // Check if engine has spawn information
    if (!task.engine_spawn || task.engine_spawn.trim() === '') {
      console.log(`[Runner] Engine '${task.engine_name}' (ID: ${task.engine_id}) has no spawn information. Task #${task.id} execution skipped.`);
      // Mark task as completed
      updateLastTaskExecuted(task.runId, task.id);
      isProcessingTask = false;
      return;
    }
    
    // Execute the task using spawn
    const result = await executeTask(task);
    
    // If task failed, stop processing (run already marked as error)
    if (!result.success) {
      console.log(`[Runner] Run #${task.runId} failed due to task #${task.id} error`);
      isProcessingTask = false;
      return;
    }
    
    // Update last_task_executed_id
    updateLastTaskExecuted(task.runId, task.id);
    
    // Check if this was the last task for this run
    const remainingTasks = taskQueue.filter(t => t.runId === task.runId);
    if (remainingTasks.length === 0) {
      // No more tasks for this run - mark as finished
      const endTime = Math.floor(Date.now() / 1000);
      db.prepare(`
        UPDATE runs 
        SET status = 'finished',
            end_datetime = ?,
            modified_date = ?
        WHERE id = ?
      `).run(endTime, endTime, task.runId);
      console.log(`[Runner] Run #${task.runId} completed successfully`);
      
      // Close log stream and wait for it to flush
      await closeRunLogStream(task.runId);
      
      // Send completion email
      notifyRunCompletion(task.runId, 'finished');
    }
    
  } catch (error) {
    console.error('[Runner] Error processing task:', error);
  } finally {
    isProcessingTask = false;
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
  const timestamp = new Date().toISOString();
  stream.write(`\n${'='.repeat(80)}\n`);
  stream.write(`Run #${runId} - Job: ${jobName}\n`);
  stream.write(`Started: ${timestamp}\n`);
  stream.write(`${'='.repeat(80)}\n\n`);
  
  runLogStreams.set(runId, stream);
  console.log(`[Logs] Created log file for run #${runId}: ${logFile}`);
}

// Write to run log
function writeToRunLog(runId, message) {
  const stream = runLogStreams.get(runId);
  if (stream && !stream.destroyed) {
    stream.write(message + '\n');
  }
}

// Close log stream for a run
function closeRunLogStream(runId) {
  return new Promise((resolve) => {
    const stream = runLogStreams.get(runId);
    if (stream && !stream.destroyed) {
      const timestamp = new Date().toISOString();
      stream.write(`\n${'='.repeat(80)}\n`);
      stream.write(`Run #${runId} completed at: ${timestamp}\n`);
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

function clearQueuedTasksForRun(runId) {
  for (let i = taskQueue.length - 1; i >= 0; i--) {
    if (taskQueue[i].runId === runId) {
      taskQueue.splice(i, 1);
    }
  }
}

async function failRun(task, errorMsg, options = {}) {
  const now = nowEpoch();
  writeToRunLog(task.runId, `\nTask #${task.id} FAILED: ${errorMsg}\n`);
  db.prepare(`
    UPDATE runs
    SET status = 'error',
        end_datetime = ?,
        result = ?,
        modified_date = ?
    WHERE id = ?
  `).run(now, errorMsg, now, task.runId);

  await closeRunLogStream(task.runId);
  if (options.notify !== false) {
    notifyRunCompletion(task.runId, 'error');
  }
  if (options.clearQueue !== false) {
    clearQueuedTasksForRun(task.runId);
  }
}

function resolveTaskOutputPath(task) {
  if (!task.output_to || typeof task.output_to !== 'string' || !task.output_to.trim()) {
    return null;
  }
  const routedOutput = routePathToRunTemp(task.output_to.trim(), task.runId);
  let resolvedOutputPath;
  if (path.isAbsolute(routedOutput)) {
    resolvedOutputPath = routedOutput;
  } else if (!path.dirname(routedOutput) || path.dirname(routedOutput) === '.') {
    resolvedOutputPath = path.join(getRunTempDir(task.runId), routedOutput);
  } else {
    resolvedOutputPath = path.resolve(process.cwd(), routedOutput);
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
  writeToRunLog(task.runId, `Query: ${JSON.stringify(query, null, 2)}\n`);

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
    writeToRunLog(task.runId, `Command: ${task.engine_spawn} ${args.join(' ')}`);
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

async function executeChildRunSynchronously(parentTask, childRun, childJob, childTasks) {
  createRunLogStream(childRun.id, childJob.name);
  writeToRunLog(childRun.id, `[Run Job] Triggered from run #${parentTask.runId}, task #${parentTask.id}`);
  for (let index = 0; index < childTasks.length; index += 1) {
    const childTask = {
      ...childTasks[index],
      runId: childRun.id,
      jobId: childJob.id,
      jobName: childJob.name,
      totalTasks: childTasks.length,
      current_retry_count: 0,
    };
    const result = await executeTask(childTask, { notifyOnFailure: false, clearQueueOnFailure: false });
    if (!result.success) {
      return result;
    }
    updateLastTaskExecuted(childRun.id, childTask.id);
  }

  const finishedAt = nowEpoch();
  db.prepare(`
    UPDATE runs
    SET status = 'finished',
        end_datetime = ?,
        modified_date = ?
    WHERE id = ?
  `).run(finishedAt, finishedAt, childRun.id);
  await closeRunLogStream(childRun.id);
  return { success: true };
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

  const inputMapping = parseTaskInputMapping(task, task.runId, runtimeContext);
  const childTasks = fetchJobTasks(targetJobId);
  const timestamp = nowEpoch();
  const runInsert = db.prepare(`
    INSERT INTO runs (
      job_id, start_datetime, scheduled_time, status, additional_notification_recipients,
      created_date, modified_date, modified_by
    ) VALUES (?, ?, 0, 'running', ?, ?, ?, ?)
  `).run(
    targetJobId,
    timestamp,
    childJob.additional_notification_recipients || '',
    timestamp,
    timestamp,
    childJob.owner || 1
  );

  const childRun = { id: runInsert.lastInsertRowid };
  storeRunInputs(childRun.id, inputMapping);
  writeToRunLog(task.runId, `[Run Job] Triggered child run #${childRun.id} for job "${childJob.name}"`);

  const childResult = await executeChildRunSynchronously(task, childRun, childJob, childTasks);
  if (!childResult.success && parsed.failIfChildFails !== false) {
    throw new Error(`Child run #${childRun.id} failed`);
  }

  const output = JSON.stringify({
    childRunId: childRun.id,
    childJobId: childJob.id,
    childJobName: childJob.name,
    inputMapping
  }, null, 2);
  recordTaskOutput(task.runId, task, { text: output, file: null });
  writeToRunLog(task.runId, `[Run Job] Child run #${childRun.id} completed successfully\n`);
  return { success: true, stdout: output, stderr: '', exitCode: 0 };
}

async function executeTaskAttempt(task, runtimeContext = {}) {
  if (task.engine_name === 'Database Query') {
    return executeDatabaseQueryAttempt(task, runtimeContext);
  }
  if (task.engine_name === 'Run Job' || task.engine_spawn === '__run_job__') {
    return executeRunJobAttempt(task, runtimeContext);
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

  return { success: false, error: 'Unknown task execution failure' };
}

async function executeTask(task, options = {}) {
  const qualifierType = String(task.qualifier_type || 'none').trim() || 'none';
  if (qualifierType !== 'for_each_item') {
    return executeSingleTask(task, { runInputs: getRunInputsMap(task.runId) }, options);
  }

  const items = resolveIterationItems(task.qualifier_source || '', task.runId, {
    runInputs: getRunInputsMap(task.runId)
  });
  writeToRunLog(task.runId, `[Qualifier] Resolved ${items.length} item(s) from ${task.qualifier_source || '(empty source)'}`);
  if (items.length === 0) {
    recordTaskOutput(task.runId, task, { text: '', file: null });
    return { success: true, stdout: '', stderr: '', exitCode: 0 };
  }

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    writeToRunLog(task.runId, `[Qualifier] Iteration ${index + 1}/${items.length} using ITEM="${item}"`);
    const result = await executeSingleTask(task, {
      item,
      itemIndex: index,
      runInputs: getRunInputsMap(task.runId)
    }, options);
    if (!result.success) {
      return result;
    }
  }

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
  taskQueue,
  LOGS_DIR
};
