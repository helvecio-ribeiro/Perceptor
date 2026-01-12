const db = require('./db');

// In-memory task queue
const taskQueue = [];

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
      // Fetch all tasks for this job, ordered by task_order
      const allTasks = db.prepare(`
        SELECT id, name, description, agent, parameters, output_dir, max_retries, task_order
        FROM tasks
        WHERE job_id = ?
        ORDER BY task_order ASC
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
        } else {
          console.log(`[Recovery] Run #${run.id} (status: running) - All tasks were completed before crash`);
        }
      }
      
      // Enqueue the tasks
      tasksToEnqueue.forEach(task => {
        taskQueue.push({
          id: task.id,
          runId: run.id,
          jobId: run.job_id,
          name: task.name,
          description: task.description,
          agent: task.agent,
          parameters: task.parameters,
          output_dir: task.output_dir,
          max_retries: task.max_retries,
          task_order: task.task_order,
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
      // Fetch all tasks for this job, ordered by task_order
      const tasks = db.prepare(`
        SELECT id, name, description, agent, parameters, output_dir, max_retries, task_order
        FROM tasks
        WHERE job_id = ?
        ORDER BY task_order ASC
      `).all(run.job_id);
      
      if (tasks.length > 0) {
        // Enqueue tasks
        tasks.forEach(task => {
          taskQueue.push({
            id: task.id,
            runId: run.id,
            jobId: run.job_id,
            name: task.name,
            description: task.description,
            agent: task.agent,
            parameters: task.parameters,
            output_dir: task.output_dir,
            max_retries: task.max_retries,
            task_order: task.task_order,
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
  
  // Then run every minute
  setInterval(() => {
    processScheduledRuns();
  }, 60000); // 60000ms = 1 minute
}

module.exports = {
  startScheduler,
  getQueueStatus,
  taskQueue
};
