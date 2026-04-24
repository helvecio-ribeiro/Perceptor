require('dotenv').config();

const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');
const packageJson = require('./package.json');
const session = require('express-session');
const bodyParser = require('body-parser');
const rfs = require('rotating-file-stream');
const db = require('./db');
const scheduler = require('./scheduler');
const WebSocket = require('ws');
const { canAccessRun, isAdmin } = require('./routes/access-control');
const { router: uiFlowsBetaRouter, closeAllRecorderSessions } = require('./routes/ui-flows-beta');
const { getSessionSecret } = require('./lib/security-config');
const { createRateLimitMiddleware } = require('./lib/simple-rate-limit');

const app = express();
app.set('trust proxy', 1);


// Create logs directory if it doesn't exist
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Create rotating write stream for server logs
const serverLogStream = rfs.createStream('server.log', {
  size: '50M', // Rotate when file size exceeds 50MB
  path: logsDir,
  compress: 'gzip' // Compress rotated files
});

// In-memory log storage (max 1000 lines)
const serverLogs = [];
const MAX_LOG_LINES = 1000;

// Override console.log to capture logs and write to rotating file
const originalConsoleLog = console.log;
console.log = function(...args) {
  const now = new Date();
  const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}:${String(now.getMilliseconds()).padStart(3, '0')}`;
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  const logEntry = `[${timestamp}] ${message}`;
  
  serverLogs.push(logEntry);
  if (serverLogs.length > MAX_LOG_LINES) {
    serverLogs.shift(); // Remove oldest log
  }
  
  // Write to rotating log file
  serverLogStream.write(logEntry + '\n');
  
  // Print to console with timestamp
  originalConsoleLog.call(console, logEntry);
};

// Also capture console.error
const originalConsoleError = console.error;
console.error = function(...args) {
  const now = new Date();
  const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}:${String(now.getMilliseconds()).padStart(3, '0')}`;
  const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  const logEntry = `[${timestamp}] ERROR: ${message}`;
  
  serverLogs.push(logEntry);
  if (serverLogs.length > MAX_LOG_LINES) {
    serverLogs.shift();
  }
  
  // Write to rotating log file
  serverLogStream.write(logEntry + '\n');
  
  // Print to console with timestamp
  originalConsoleError.call(console, logEntry);
};

// Load SSL certificate
const options = {
  key: fs.readFileSync('server.key'),
  cert: fs.readFileSync('server.cert')
};

app.use(bodyParser.json());
app.use(session({
  secret: getSessionSecret(),
  name: 'versa.sid',
  resave: false,
  saveUninitialized: false,
  rolling: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto',
    maxAge: 12 * 60 * 60 * 1000,
  },
}));
app.use(express.static('public'));
app.use('/static', express.static('static'));
app.use('/docs', express.static('docs'));

const helpDocsIndex = [
  { id: 'overview', title: 'Overview', group: 'Start Here', path: 'user/01-overview.md' },
  { id: 'getting-started', title: 'Getting Started', group: 'Start Here', path: 'user/02-getting-started.md' },
  { id: 'jobs-and-tasks', title: 'Jobs and Tasks', group: 'Core Workflows', path: 'user/03-jobs-and-tasks.md' },
  { id: 'runs-and-monitoring', title: 'Runs and Monitoring', group: 'Core Workflows', path: 'user/04-runs-and-monitoring.md' },
  { id: 'engines-settings-prompts', title: 'Engines, Settings, and Prompts', group: 'Core Workflows', path: 'user/05-engines-settings-prompts.md' },
  { id: 'ui-flows-and-templates', title: 'UI Flows and Templates', group: 'Core Workflows', path: 'user/06-ui-flows-and-templates.md' },
  { id: 'layouts-and-dynamic-tables', title: 'Layouts and Dynamic Tables', group: 'Core Workflows', path: 'user/07-layouts-and-dynamic-tables.md' },
  { id: 'troubleshooting-and-faq', title: 'Troubleshooting and FAQ', group: 'Troubleshooting', path: 'user/08-troubleshooting-and-faq.md' },
  { id: 'case-study-curp-validation', title: 'Case Study: Validate CURPs From Excel', group: 'Case Studies', path: 'user/09-case-study-curp-validation-from-excel.md' },
  { id: 'case-study-http-engine-ratings', title: 'Case Study: Collect App Ratings With The HTTP Engine', group: 'Case Studies', path: 'user/10-case-study-http-engine-ratings-ingestion.md' },
];

function extractHelpH3Sections(markdown) {
  const text = String(markdown || '');
  const matches = text.match(/^#{2,4}\s+(.+)$/gm) || [];
  return matches
    .map((line) => line.replace(/^#{2,4}\s+/, '').trim())
    .filter(Boolean);
}

function buildHelpDocsMetadata() {
  const docsRoot = path.join(__dirname, 'docs');
  return helpDocsIndex.map((doc) => {
    const absolutePath = path.join(docsRoot, doc.path);
    const markdown = fs.readFileSync(absolutePath, 'utf8');
    return {
      ...doc,
      url: `/docs/${doc.path}`,
      sections: extractHelpH3Sections(markdown),
    };
  });
}

const helpDocsMetadata = buildHelpDocsMetadata();

// API request logging middleware
app.use('/api', (req, res, next) => {
  const startTime = Date.now();
  
  // Capture the original res.json and res.send to log status code
  const originalJson = res.json;
  const originalSend = res.send;
  let logged = false;
  
  const logRequest = () => {
    if (!logged) {
      logged = true;
      const duration = Date.now() - startTime;
      console.log(`API: ${req.method} ${req.originalUrl} - ${res.statusCode} (${duration}ms)`);
    }
  };
  
  res.json = function(data) {
    logRequest();
    return originalJson.call(this, data);
  };
  
  res.send = function(data) {
    logRequest();
    return originalSend.call(this, data);
  };
  
  // Also log on response finish (catches cases where neither json nor send is called)
  res.on('finish', logRequest);
  
  next();
});

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});

app.get('/api/app-meta', (req, res) => {
  res.json({
    version: packageJson.version
  });
});

app.get('/api/help/index', (req, res) => {
  try {
    res.json({ docs: helpDocsMetadata });
  } catch (error) {
    console.error('Failed to build help index:', error);
    res.status(500).json({ error: 'Failed to load help index' });
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/users', require('./routes/users'));
app.use('/api/runs', require('./routes/runs'));
app.use('/api/engines', require('./routes/engines'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/layouts', require('./routes/layouts'));
app.use('/api/dynamic-tables', require('./routes/dynamic-tables'));
app.use('/api/files', require('./routes/files'));
app.use('/api/task-helpers', require('./routes/task-helpers'));
app.use('/api/ui-flows-beta', uiFlowsBetaRouter);

// Client-side error logging
const clientLogRateLimit = createRateLimitMiddleware({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'client-logs',
  keyFn: (req) => req.session?.userId || req.ip,
  message: 'Too many client log requests',
});

app.post('/api/client-logs', clientLogRateLimit, (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  const { level, message, component, context, error } = req.body || {};
  const userId = req.session.userId;
  const payload = {
    userId,
    component: component || 'unknown',
    message: message || 'Client log',
    context: context || null,
    error: error || null
  };

  if (level === 'error') {
    console.error('[Client]', payload);
  } else {
    console.log('[Client]', payload);
  }
  res.json({ success: true });
});

// REST endpoint for polling
app.get('/api/connected-users', (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  res.json({ count: activeConnections });
});

// Queue status endpoint
app.get('/api/queue/status', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  if (!isAdmin(req.session.userId)) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  res.json(scheduler.getQueueStatus());
});

// Logs endpoint (admin only)
app.get('/api/logs', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  
  if (!isAdmin(req.session.userId)) {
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

  if (!canAccessRun(req.session.userId, id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  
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

// List replay files for a run (max 5)
app.get('/api/runs/:id/replays', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }

  const { id } = req.params;
  if (!canAccessRun(req.session.userId, id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const logsDir = scheduler.LOGS_DIR;

  try {
    const prefix = `run_${id}_replay`;
    const files = fs.readdirSync(logsDir)
      .filter(name => name.startsWith(prefix) && name.endsWith('.mp4'))
      .sort((a, b) => {
        const getSuffix = (name) => {
          const match = name.match(/_replay_(\d+)\.mp4$/);
          return match ? parseInt(match[1], 10) : 1;
        };
        return getSuffix(a) - getSuffix(b);
      })
      .slice(0, 5)
      .map(name => ({
        name,
        url: `/api/runs/${id}/replay/${encodeURIComponent(name)}`
      }));

    res.json({ files });
  } catch (error) {
    console.error('Error listing replay files:', error);
    res.status(500).json({ error: 'Failed to list replay files' });
  }
});

// Serve a replay file for a run
app.get('/api/runs/:id/replay/:file', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }

  const { id, file } = req.params;
  if (!canAccessRun(req.session.userId, id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const safeName = decodeURIComponent(file);
  const prefix = `run_${id}_replay`;

  if (!safeName.startsWith(prefix) || !safeName.endsWith('.mp4')) {
    return res.status(400).json({ error: 'Invalid replay file' });
  }

  const filePath = path.join(scheduler.LOGS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Replay file not found' });
  }

  res.sendFile(path.resolve(filePath));
});

// List screenshot files for a run (max 5)
app.get('/api/runs/:id/screenshots', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }

  const { id } = req.params;
  if (!canAccessRun(req.session.userId, id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const logsDir = scheduler.LOGS_DIR;

  try {
    const prefix = `run_${id}_error-step-`;
    const files = fs.readdirSync(logsDir)
      .filter(name => name.startsWith(prefix) && name.endsWith('.png'))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 5)
      .map(name => ({
        name,
        url: `/api/runs/${id}/screenshot/${encodeURIComponent(name)}`
      }));

    res.json({ files });
  } catch (error) {
    console.error('Error listing screenshot files:', error);
    res.status(500).json({ error: 'Failed to list screenshot files' });
  }
});

// Serve a screenshot file for a run
app.get('/api/runs/:id/screenshot/:file', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in' });
  }

  const { id, file } = req.params;
  if (!canAccessRun(req.session.userId, id)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const safeName = decodeURIComponent(file);
  const prefix = `run_${id}_error-step-`;

  if (!safeName.startsWith(prefix) || !safeName.endsWith('.png') || safeName !== path.basename(safeName)) {
    return res.status(400).json({ error: 'Invalid screenshot file' });
  }

  const filePath = path.join(scheduler.LOGS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Screenshot file not found' });
  }

  res.sendFile(path.resolve(filePath));
});

const server = https.createServer(options, app).listen(3000, '0.0.0.0', () => {
  console.log('Versa server running on https://localhost:3000');
  console.log('Also accessible via https://<your-ip>:3000');
  
  // Start the task scheduler
  scheduler.startScheduler();
});

const wss = new WebSocket.Server({ server });

let activeConnections = 0;

wss.on('connection', function connection(ws) {
  const client = ws.connectionAddress || ws._socket.remoteAddress;
  console.log('Connection from ', client);
  activeConnections++;
  ws.on('close', function close() {
    activeConnections--;
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, closing server log stream...');
  closeAllRecorderSessions().catch(() => {});
  serverLogStream.end();
});

process.on('SIGINT', () => {
  console.log('SIGINT received, closing server log stream...');
  closeAllRecorderSessions().catch(() => {});
  serverLogStream.end();
  process.exit(0);
});

process.on('exit', () => {
  closeAllRecorderSessions().catch(() => {});
});
