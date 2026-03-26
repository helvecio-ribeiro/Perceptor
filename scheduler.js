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

// In-memory task queue
const taskQueue = [];
let isProcessingTask = false;

// Map to store log streams for active runs
const runLogStreams = new Map();

function nowEpoch() {
  return Math.floor(Date.now() / 1000);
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

function substituteRuntimeOutputMacros(text, runId) {
  if (!text || typeof text !== 'string' || !runId) {
    return text;
  }
  let result = text;
  const requiresTaskOutput = result.includes('{TASK_OUTPUT}');
  const requiresTaskFile = result.includes('{TASK_FILE}');
  if (!requiresTaskOutput && !requiresTaskFile) {
    return result;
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
  return result;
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
    
    // If task is being retried, don't update progress or check completion
    if (result.retry) {
      console.log(`[Runner] Task #${task.id} will be retried, continuing processing`);
      isProcessingTask = false;
      return;
    }
    
    // If task failed (no retries left), stop processing (run already marked as error)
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
function substituteMacros(text, runId = null) {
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

    if (macroName === 'TASK_OUTPUT' || macroName === 'TASK_FILE') {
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

  return substituteRuntimeOutputMacros(result, runId);
}

// Execute Database Query engine task
async function executeDatabaseQueryTask(task, resolve, reject) {
  const { executeDatabaseQuery } = require('./database-query-executor');
  
  try {
    console.log(`[Runner] Executing Database Query for task #${task.task_order + 1}/${task.totalTasks}`);
    writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
    writeToRunLog(task.runId, `Engine: Database Query`);
    writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);
    
    // Parse the query JSON from parameters
    let query;
    try {
      // Substitute macros first
      const substitutedParams = substituteMacros(task.parameters, task.runId);
      query = JSON.parse(substitutedParams);
      writeToRunLog(task.runId, `Query: ${JSON.stringify(query, null, 2)}\n`);
    } catch (error) {
      const errorMsg = `Invalid JSON in parameters: ${error.message}`;
      console.error(`[Runner] [Task #${task.id}] ${errorMsg}`);
      writeToRunLog(task.runId, `ERROR: ${errorMsg}\n`);
      
      const now = Math.floor(Date.now() / 1000);
      db.prepare(`
        UPDATE runs 
        SET status = 'error',
            end_datetime = ?,
            result = ?,
            modified_date = ?
        WHERE id = ?
      `).run(now, errorMsg, now, task.runId);
      
      await closeRunLogStream(task.runId);
      notifyRunCompletion(task.runId, 'error');
      
      return resolve({ success: false, error: errorMsg });
    }
    
    // Execute the query directly
    try {
      const result = executeDatabaseQuery(query);
      
      // Success
      const output = JSON.stringify(result, null, 2);
      console.log(`[Runner] [Task #${task.id}] Query successful`);
      
      let resolvedTaskFile = null;

      if (result.operation === 'select') {
        writeToRunLog(task.runId, `\nRows returned: ${result.rowCount}\n`);
        
        if (result.rowCount > 0) {
          // Convert to CSV format
          const data = result.data;
          const headers = Object.keys(data[0]);
          
          // Helper function to escape CSV values
          const escapeCsvValue = (value) => {
            if (value === null || value === undefined) return '';
            const strValue = String(value);
            // If value contains comma, newline, or double quote, wrap in quotes and escape quotes
            if (strValue.includes(',') || strValue.includes('\n') || strValue.includes('"')) {
              return `"${strValue.replace(/"/g, '""')}"`;
            }
            return strValue;
          };
          
          // Generate CSV header
          const csvHeader = headers.map(h => escapeCsvValue(h)).join(',');
          
          // Generate CSV rows
          const csvRows = data.map(row => 
            headers.map(header => escapeCsvValue(row[header])).join(',')
          );
          
          // Combine header and rows
          const csv = [csvHeader, ...csvRows].join('\n');
          
          writeToRunLog(task.runId, `\nData (CSV format):\n${csv}\n`);
          
          // is there an output_to file?
          if (task.output_to && typeof task.output_to === 'string' && task.output_to.trim()) {
            // If not absolute, resolve under logs/tmp
            const outputPath = path.isAbsolute(task.output_to)
              ? task.output_to
              : path.join(__dirname, 'logs', 'tmp', task.output_to);
            
            // Write CSV to file
            fs.writeFileSync(outputPath, csv, 'utf8');
            writeToRunLog(task.runId, `\nData written to file: ${outputPath}\n`);
            resolvedTaskFile = outputPath;
          }
            
          // If too many rows, indicate only first 100 shown
          if (result.rowCount > 100) {
            writeToRunLog(task.runId, `\n(Showing all ${result.rowCount} rows in CSV format above)\n`);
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
      recordTaskOutput(task.runId, task, {
        text: output,
        file: resolvedTaskFile
      });
      resolve({ success: true, stdout: output, stderr: '', exitCode: 0 });
      
    } catch (error) {
      // Query execution error
      const errorMsg = error.message || 'Unknown error';
      console.error(`[Runner] [Task #${task.id}] Query failed: ${errorMsg}`);
      writeToRunLog(task.runId, `\nERROR: ${errorMsg}\n`);
      
      const currentRetry = task.current_retry_count || 0;
      const maxRetries = task.max_retries || 0;
      
      if (currentRetry < maxRetries) {
        const nextRetry = currentRetry + 1;
        console.log(`[Runner] Retrying task #${task.id} (attempt ${nextRetry + 1}/${maxRetries + 1}) in 5 seconds...`);
        writeToRunLog(task.runId, `Retrying task in 5 seconds...\n`);
        
        setTimeout(() => {
          taskQueue.unshift({
            ...task,
            current_retry_count: nextRetry,
            status: 'retry',
            enqueuedAt: Date.now()
          });
          console.log(`[Runner] Task #${task.id} re-enqueued for retry ${nextRetry + 1}/${maxRetries + 1}`);
        }, 5000);
        
        resolve({ success: true, retry: true, error: errorMsg });
      } else {
        const now = Math.floor(Date.now() / 1000);
        db.prepare(`
          UPDATE runs 
          SET status = 'error',
              end_datetime = ?,
              result = ?,
              modified_date = ?
          WHERE id = ?
        `).run(now, `Query failed: ${errorMsg}`, now, task.runId);
        
        await closeRunLogStream(task.runId);
        notifyRunCompletion(task.runId, 'error');
        
        // Clear remaining tasks for this run
        for (let i = taskQueue.length - 1; i >= 0; i--) {
          if (taskQueue[i].runId === task.runId) {
            taskQueue.splice(i, 1);
          }
        }
        
        resolve({ success: false, error: errorMsg });
      }
    }
    
  } catch (error) {
    console.error(`[Runner] Error executing Database Query task #${task.id}:`, error);
    reject(error);
  }
}

// Execute a task using spawn
function executeTask(task) {
  return new Promise(async (resolve, reject) => {
    try {
      // Special handling for Database Query engine
      if (task.engine_name === 'Database Query') {
        return executeDatabaseQueryTask(task, resolve, reject);
      }
      
      // Parse parameters as command arguments
      let args = [];
      if (task.parameters) {
        // First, substitute any macros in the parameters
        const substitutedParams = substituteMacros(task.parameters, task.runId);
        
        try {
          const params = JSON.parse(substitutedParams);
          if (Array.isArray(params)) {
            args = params;
          } else if (typeof params === 'string') {
            args = params.split(' ').filter(a => a.length > 0);
          }
        } catch (e) {
          // If not JSON, split by spaces
          args = substitutedParams.split(' ').filter(a => a.length > 0);
        }
      }
      
      console.log(`[Runner] Spawning ${task.engine_spawn} for task #${task.task_order + 1}/${task.totalTasks}`);
      writeToRunLog(task.runId, `\n[Task #${task.task_order + 1}/${task.totalTasks}: ${task.name}]`);
      writeToRunLog(task.runId, `Command: ${task.engine_spawn} ${args.join(' ')}`);
      writeToRunLog(task.runId, `Started: ${new Date().toISOString()}\n`);
      
      // Spawn the process with run context in environment
      const child = spawn(task.engine_spawn, args, {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PERCEPTOR_RUN_ID: task.runId.toString(),
          PERCEPTOR_TASK_ID: task.id.toString(),
          PERCEPTOR_JOB_NAME: task.jobName || 'unknown'
        }
      });
      
      let stdout = '';
      let stderr = '';
      let errorHandled = false; // Flag to prevent duplicate error handling
      
      // --- Output file handling ---
      let resolvedOutputPath = null;
      if (task.output_to && typeof task.output_to === 'string' && task.output_to.trim()) {
        // If not absolute, resolve under logs/tmp
        resolvedOutputPath = path.isAbsolute(task.output_to)
          ? task.output_to
          : path.join(__dirname, 'logs', 'tmp', task.output_to);
        // Log the resolved path
        console.log(`[Runner] [Task #${task.id}] Output will be written to: ${resolvedOutputPath}`);
        writeToRunLog(task.runId, `[Runner] Output will be written to: ${resolvedOutputPath}`);
        // Ensure parent directory exists
        const parentDir = path.dirname(resolvedOutputPath);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
      }

      // Capture stdout
      child.stdout.on('data', (data) => {
        const output = data.toString();
        stdout += output;
        console.log(`[Runner] [Task #${task.id}] ${output.trim()}`);
        writeToRunLog(task.runId, output.trim());
        // If output_to is specified, append output to the file
        if (resolvedOutputPath) {
          try {
            fs.appendFileSync(resolvedOutputPath, output);
          } catch (err) {
            console.error(`[Runner] [Task #${task.id}] Failed to write to output file '${resolvedOutputPath}':`, err);
            writeToRunLog(task.runId, `[ERROR] Failed to write to output file '${resolvedOutputPath}': ${err.message}`);
          }
        }
      });

      // Capture stderr
      child.stderr.on('data', (data) => {
        const output = data.toString();
        stderr += output;
        console.error(`[Runner] [Task #${task.id}] ERROR: ${output.trim()}`);
        writeToRunLog(task.runId, `ERROR: ${output.trim()}`);
        // If output_to is specified, append error output to the file
        if (resolvedOutputPath) {
          try {
            fs.appendFileSync(resolvedOutputPath, output);
          } catch (err) {
            console.error(`[Runner] [Task #${task.id}] Failed to write to output file '${resolvedOutputPath}':`, err);
            writeToRunLog(task.runId, `[ERROR] Failed to write to output file '${resolvedOutputPath}': ${err.message}`);
          }
        }
      });
      
      // Handle process completion
      child.on('close', async (code) => {
        if (code === 0) {
          console.log(`[Runner] Task #${task.id} completed successfully`);
          writeToRunLog(task.runId, `\nTask #${task.id} completed successfully (exit code: 0)\n`);
          recordTaskOutput(task.runId, task, {
            text: stdout,
            file: resolvedOutputPath
          });
          resolve({ success: true, stdout, stderr, exitCode: code });
        } else {
          // Skip if error was already handled
          if (errorHandled) {
            return;
          }
          errorHandled = true;
          
          const currentRetry = task.current_retry_count || 0;
          const maxRetries = task.max_retries || 0;
          
          console.error(`[Runner] Task #${task.id} failed with exit code ${code} (Attempt ${currentRetry + 1}/${maxRetries + 1})`);
          writeToRunLog(task.runId, `\nTask #${task.id} FAILED with exit code: ${code} (Attempt ${currentRetry + 1}/${maxRetries + 1})\n`);
          
          // Check if we should retry
          if (currentRetry < maxRetries) {
            const nextRetry = currentRetry + 1;
            console.log(`[Runner] Retrying task #${task.id} (attempt ${nextRetry + 1}/${maxRetries + 1}) in 5 seconds...`);
            writeToRunLog(task.runId, `Retrying task in 5 seconds...\n`);
            
            // Re-enqueue the task with incremented retry count after 5 second delay
            setTimeout(() => {
              taskQueue.unshift({
                ...task,
                current_retry_count: nextRetry,
                status: 'retry',
                enqueuedAt: Date.now()
              });
              console.log(`[Runner] Task #${task.id} re-enqueued for retry ${nextRetry + 1}/${maxRetries + 1}`);
            }, 5000);
            
            resolve({ success: true, retry: true, stdout, stderr, exitCode: code });
          } else {
            // All retries exhausted - mark run as error
            console.error(`[Runner] Task #${task.id} failed after ${maxRetries + 1} attempts`);
            writeToRunLog(task.runId, `\nTask #${task.id} FAILED after ${maxRetries + 1} attempts. Run terminated.\n`);
            
            const now = Math.floor(Date.now() / 1000);
            db.prepare(`
              UPDATE runs 
              SET status = 'error',
                  end_datetime = ?,
                  result = ?,
                  modified_date = ?
              WHERE id = ?
            `).run(now, `Task #${task.id} failed with exit code ${code} after ${maxRetries + 1} attempts\n${stderr}`, now, task.runId);
            
            // Close log stream for failed run and wait for it to flush
            await closeRunLogStream(task.runId);
            
            // Send error notification email
            notifyRunCompletion(task.runId, 'error');
            
            // Clear remaining tasks for this run from the queue
            for (let i = taskQueue.length - 1; i >= 0; i--) {
              if (taskQueue[i].runId === task.runId) {
                taskQueue.splice(i, 1);
              }
            }
            
            resolve({ success: false, stdout, stderr, exitCode: code });
          }
        }
      });
      
      // Handle process errors
      child.on('error', async (error) => {
        // Skip if error was already handled
        if (errorHandled) {
          return;
        }
        errorHandled = true;
        
        const currentRetry = task.current_retry_count || 0;
        const maxRetries = task.max_retries || 0;
        
        console.error(`[Runner] Failed to start task #${task.id}: ${error.message} (Attempt ${currentRetry + 1}/${maxRetries + 1})`);
        writeToRunLog(task.runId, `\nFailed to spawn process: ${error.message} (Attempt ${currentRetry + 1}/${maxRetries + 1})\n`);
        
        // Check if we should retry
        if (currentRetry < maxRetries) {
          const nextRetry = currentRetry + 1;
          console.log(`[Runner] Retrying task #${task.id} (attempt ${nextRetry + 1}/${maxRetries + 1}) in 5 seconds...`);
          writeToRunLog(task.runId, `Retrying task in 5 seconds...\n`);
          
          // Re-enqueue the task with incremented retry count after 5 second delay
          setTimeout(() => {
            taskQueue.unshift({
              ...task,
              current_retry_count: nextRetry,
              status: 'retry',
              enqueuedAt: Date.now()
            });
            console.log(`[Runner] Task #${task.id} re-enqueued for retry ${nextRetry + 1}/${maxRetries + 1}`);
          }, 5000);
          
          resolve({ success: true, retry: true, error: error.message });
        } else {
          // All retries exhausted - mark run as error
          console.error(`[Runner] Task #${task.id} spawn failed after ${maxRetries + 1} attempts`);
          writeToRunLog(task.runId, `\nTask #${task.id} spawn FAILED after ${maxRetries + 1} attempts. Run terminated.\n`);
          
          const now = Math.floor(Date.now() / 1000);
          db.prepare(`
            UPDATE runs 
            SET status = 'error',
                end_datetime = ?,
                result = ?,
                modified_date = ?
            WHERE id = ?
          `).run(now, `Failed to spawn process after ${maxRetries + 1} attempts: ${error.message}`, now, task.runId);
          
          // Close log stream for failed run and wait for it to flush
          await closeRunLogStream(task.runId);
          
          // Send error notification email
          notifyRunCompletion(task.runId, 'error');
          
          // Clear remaining tasks for this run
          for (let i = taskQueue.length - 1; i >= 0; i--) {
            if (taskQueue[i].runId === task.runId) {
              taskQueue.splice(i, 1);
            }
          }
          
          reject(error);
        }
      });
      
    } catch (error) {
      console.error(`[Runner] Error executing task #${task.id}:`, error);
      const now = nowEpoch();
      const errorMsg = error.message || 'Unknown error';
      writeToRunLog(task.runId, `\nTask #${task.id} FAILED before execution: ${errorMsg}\n`);
      db.prepare(`
        UPDATE runs
        SET status = 'error',
            end_datetime = ?,
            result = ?,
            modified_date = ?
        WHERE id = ?
      `).run(now, `Task #${task.id} failed before execution: ${errorMsg}`, now, task.runId);

      await closeRunLogStream(task.runId);
      notifyRunCompletion(task.runId, 'error');

      for (let i = taskQueue.length - 1; i >= 0; i--) {
        if (taskQueue[i].runId === task.runId) {
          taskQueue.splice(i, 1);
        }
      }

      resolve({ success: false, error: errorMsg });
    }
  });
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
