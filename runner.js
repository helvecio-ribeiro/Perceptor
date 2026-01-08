const db = require('./db');

// Mock GBM run function
function runGBM(config) {
  // Simulate GBM training
  console.log('Running GBM with config:', config);
  // Mock result
  const accuracy = 0.8 + Math.random() * 0.2; // Random accuracy between 0.8 and 1.0
  const model = {
    type: 'GBM',
    params: config,
    trained: true
  };
  return { accuracy, model };
}

console.log('GBM Perceptor Runner started');

setInterval(() => {
  const jobs = db.prepare('SELECT * FROM jobs WHERE status = ?').all('pending');
  for (const job of jobs) {
    console.log(`Processing job ${job.id}`);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(job.task_id);
    const config = JSON.parse(task.config);
    const result = runGBM(config);
    db.prepare('UPDATE jobs SET status = ?, result = ? WHERE id = ?').run('completed', JSON.stringify(result), job.id);
    console.log(`Job ${job.id} completed`);
  }
}, 5000); // Check every 5 seconds