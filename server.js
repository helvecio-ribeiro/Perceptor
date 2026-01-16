const express = require('express');
const https = require('https');
const fs = require('fs');
const session = require('express-session');
const bodyParser = require('body-parser');
const db = require('./db');
const scheduler = require('./scheduler');

const app = express();

// In-memory log storage (max 1000 lines)
const serverLogs = [];
const MAX_LOG_LINES = 1000;

// Override console.log to capture logs
const originalConsoleLog = console.log;
console.log = function(...args) {
  const timestamp = new Date().toISOString();
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  const logEntry = `[${timestamp}] ${message}`;
  
  serverLogs.push(logEntry);
  if (serverLogs.length > MAX_LOG_LINES) {
    serverLogs.shift(); // Remove oldest log
  }
  
  originalConsoleLog.apply(console, args);
};

// Also capture console.error
const originalConsoleError = console.error;
console.error = function(...args) {
  const timestamp = new Date().toISOString();
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  const logEntry = `[${timestamp}] ERROR: ${message}`;
  
  serverLogs.push(logEntry);
  if (serverLogs.length > MAX_LOG_LINES) {
    serverLogs.shift();
  }
  
  originalConsoleError.apply(console, args);
};

// Load SSL certificate
const options = {
  key: fs.readFileSync('server.key'),
  cert: fs.readFileSync('server.cert')
};

app.use(bodyParser.json());
app.use(session({
  secret: 'gbm-perceptor-secret-key',
  resave: false,
  saveUninitialized: false
}));
app.use(express.static('public'));
app.use('/static', express.static('static'));

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/users', require('./routes/users'));
app.use('/api/runs', require('./routes/runs'));
app.use('/api/engines', require('./routes/engines'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/layouts', require('./routes/layouts'));
app.use('/api/dynamic-tables', require('./routes/dynamic-tables'));

// Queue status endpoint
app.get('/api/queue/status', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  res.json(scheduler.getQueueStatus());
});

// Logs endpoint (admin only)
app.get('/api/logs', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  
  // Check if user is admin
  const user = db.prepare('SELECT admin FROM users WHERE id = ?').get(req.session.userId);
  if (!user || !user.admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  
  res.json({ logs: serverLogs.join('\n') });
});

// Get logs for a specific run
app.get('/api/runs/:id/logs', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  
  const { id } = req.params;
  
  // Get run status
  const run = db.prepare('SELECT status FROM runs WHERE id = ?').get(id);
  if (!run) {
    return res.status(404).json({ error: 'Run not found' });
  }
  
  const logFile = require('path').join(scheduler.LOGS_DIR, `run_${id}.log`);
  
  require('fs').readFile(logFile, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        return res.json({ logs: 'No logs available for this run yet.', status: run.status });
      }
      console.error('Error reading run log:', err);
      return res.status(500).json({ error: 'Failed to read log file' });
    }
    res.json({ logs: data, status: run.status });
  });
});

https.createServer(options, app).listen(3000, '0.0.0.0', () => {
  console.log('GBM Perceptor MVP server running on https://localhost:3000');
  console.log('Also accessible via https://<your-ip>:3000');
  
  // Start the task scheduler
  scheduler.startScheduler();
});