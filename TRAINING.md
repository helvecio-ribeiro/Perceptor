# Perceptor Training Guide for AI Assistants

This document provides comprehensive context for AI assistants (like Claude 4.5) to understand and modify the Perceptor codebase effectively. Use this as training material when starting work on this project.

---

## Project Overview

**Perceptor** is a full-stack job scheduling and task execution system built with Node.js, Express, SQLite, and vanilla JavaScript. It manages workflows where:
- Users create **Jobs** (containers for related tasks)
- Jobs contain **Tasks** (individual units of work executed in sequence)
- Tasks use **Engines** (Python, Bash, Node, Puppeteer, etc.) to execute commands
- The system schedules **Runs** (job executions) and logs all output
- Email notifications are sent to job owners when runs complete

**Key Philosophy:** Simple, maintainable code without heavy frameworks. Vanilla JavaScript on frontend, synchronous SQLite operations, session-based auth.

**Supported Engines:**
- **Python/Bash/Node**: Standard script execution
- **Puppeteer**: Browser automation with video recording (Chrome DevTools Recorder playback)

---

## Architecture at a Glance

```
┌─────────────────────────────────────────────────────────────┐
│                     Browser (SPA)                           │
│  index.html + app.js + styles.css                          │
│  Async components in public/components/*/view.html         │
  - **Preview Modal:** Before creating a table from Excel/CSV, users can rename columns or delete unwanted columns directly in the preview modal. This allows for custom schema adjustment before import.
└─────────────────────┬───────────────────────────────────────┘
                      │ HTTP/JSON API
┌─────────────────────▼───────────────────────────────────────┐
│                   Express Server                            │
│  server.js (main entry point)                              │
│  ├─ routes/ (auth, jobs, tasks, runs, etc.)               │
│  ├─ scheduler.js (background task processor)              │
│  ├─ emailer.js (nodemailer integration)                   │
│  └─ db.js (SQLite schema & migrations)                    │
└─────────────────────┬───────────────────────────────────────┘
                      │
┌─────────────────────▼───────────────────────────────────────┐
│                SQLite Database                              │
│  perceptor.db (auto-created)                               │
│  Tables: users, jobs, tasks, engines, runs, settings       │
└─────────────────────────────────────────────────────────────┘
```

---

## File Structure & Responsibilities

### Backend Core Files

#### `server.js`
- **Purpose:** Express app initialization, middleware setup, route mounting
- **Key Components:**
  - Session management with `express-session`
  - Cookie parser for auth
  - Static file serving from `/public`
  - API route mounting under `/api/*`
  - Scheduler integration (runs in same process)
  - HTTPS server using `server.key` and `server.cert` in the project root
  - Client log endpoint: `POST /api/client-logs` (frontend component error logging)
- **Modification Tips:**
  - Add new route files here: `app.use('/api/newroute', require('./routes/newroute'))`
  - Middleware changes affect all routes
  - Port is hardcoded to 3000 in `https.createServer(...).listen(3000, ...)`

#### `db.js`
- **Purpose:** Database schema definition, migrations, initialization
- **Key Components:**
  - Creates all tables with `CREATE TABLE IF NOT EXISTS`
  - Foreign key constraints enabled
  - Ad-hoc schema evolution via `ALTER TABLE` wrapped in try/catch
  - Auto-approves 'admin' user on first run
  - Optional bootstrap script: `npm run bootstrap-db` (creates system tables and seeds settings with encryption)
- **Modification Tips:**
  - Add new columns with explicit `ALTER TABLE` blocks (current pattern)
  - Use `INTEGER` for Unix timestamps (seconds since epoch)
  - Use `CHECK` constraints for enums
  - Export `db` for use in routes: `module.exports = db;`

#### `scheduler.js`
- **Purpose:** Background task queue processor and job scheduler
- **Key Components:**
  - `taskQueue`: In-memory array of pending tasks (FIFO)
  - `processScheduledRuns()`: Checks for jobs to start (every 10 seconds - reduced from 60s)
  - `processTaskQueue()`: Executes tasks from queue (every 5 seconds)
  - `recoverInterruptedRuns()`: Resumes crashed runs on server restart
  - `executeTask()`: Spawns child processes using `engine.spawn` command (checks for Database Query engine first)
  - `executeDatabaseQueryTask()`: Special handler for Database Query engine - makes HTTP request to CRUD API
  - `runLogStreams`: Map of active file streams for run logs
  - `closeRunLogStream()`: Returns Promise with configurable delay (LOG_SYNC_DELAY)
- **Database Query Engine:**
  - Special engine type that executes JSON queries against dynamic tables
  - Parameters field contains the JSON query object
  - Makes HTTP POST to `/api/dynamic-tables/api/query`
  - Logs results directly to run log (row count, data, insert ID, changes count)
  - Supports `upload` operation (CSV source under `logs/tmp/`, headers ignored)
  - Upload ignores identity/PK columns when matching CSV schema
  - Supports macro substitution in parameters
  - Includes retry logic like other engines
- **Important Patterns:**
  - Tasks have `task_order` (0-based in DB) displayed as 1-based in logs: Task #1/2, Task #2/2
- Run status flow: `scheduled → started → running → finished/error/aborted`
- Repeat units support minutes, hours, days, or weeks
- Recurring runs reschedule after finish or error (aborted runs do not repeat)
- Next schedule uses the current run’s `scheduled_time` (fallback to `start_datetime`/`now` if missing)
- Repeat value is validated in the UI to be at least 1
  - Log files: `logs/run_{id}.log` (one per run)
  - Email notifications sent at completion (finished/error/aborted) after awaiting log flush
  - `errorHandled` flag prevents duplicate email sends on concurrent error/close events
- **Modification Tips:**
  - Change polling intervals: Edit `setInterval()` values (processScheduledRuns: ~220, processTaskQueue: ~250)
  - Add new task execution logic in `executeTask()`
  - Always `await closeRunLogStream()` before sending emails (ensures logs are flushed)
  - Use `notifyRunCompletion()` for email alerts
  - Event handlers in executeTask (child.on) must be async to support await calls

#### `emailer.js`
- **Purpose:** Email notification system using nodemailer
- **Key Components:**
  - SMTP configuration from `.env` file
  - `sendRunCompletionEmail()`: Main function for sending notifications
  - HTML and plain text email templates
  - Reads run logs from `logs/` directory with configurable delay
  - Graceful error handling for SMTP connection failures
- **Configuration:**
  - Environment variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `BASE_URL`
  - Default sender: `no-reply@gbm.com.mx`
  - Development: Conditional maildev startup via `start.js` when `SMTP_HOST=localhost`
  - Production: Uses external SMTP server (e.g., Gmail)
  - Maildev web UI: http://localhost:1080 (development only)
- **Modification Tips:**
  - Update email templates in `htmlBody` and `textBody`
  - Add new email types by creating similar functions
  - View sent emails in development at http://localhost:1080
  - Adjust LOG_SYNC_DELAY setting if emails have incomplete logs

#### `start.js`
- **Purpose:** Conditional startup script for development vs production
- **Key Logic:**
  - Reads `SMTP_HOST` from `.env` file
  - If `SMTP_HOST=localhost`: Starts maildev SMTP server (port 1025) + web UI (port 1080)
  - Otherwise: Production mode (no maildev, uses external SMTP)
  - Spawns main server process regardless of mode
- **Modification Tips:**
  - Invoked via `npm start` (package.json)
  - Add conditional services here (e.g., redis, workers)
- Uses `spawn()` with `inherit` to pass through stdout/stderr

---

## Local HTTPS (Mac mini / internal)

For internal/local deployments on macOS where you want HTTPS without warnings, use Nginx as a reverse proxy with a locally trusted cert:

- Script: `tools/install_nginx.sh`
  - Installs `nginx` and `mkcert`
  - Generates a trusted certificate for `perceptor.internal`
  - Configures Nginx to terminate TLS on 443 and proxy to `https://localhost:3000`

After running the script, ensure `perceptor.internal` resolves to the Mac mini (DNS or `/etc/hosts`), then start Perceptor with `npm start`.

### Backend Routes (`routes/`)

All route files follow this pattern:
```javascript
const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth); // Protect all routes

router.get('/', (req, res) => { /* LIST */ });
router.post('/', (req, res) => { /* CREATE */ });
router.put('/:id', (req, res) => { /* UPDATE */ });
router.delete('/:id', (req, res) => { /* DELETE */ });

module.exports = router;
```

#### `routes/auth.js`
- No `requireAuth` middleware (public endpoints)
- `POST /signup`: Creates user (pending approval unless username is 'admin')
- `POST /login`: Validates credentials, creates session
- `POST /logout`: Destroys session
- Uses Argon2 for password hashing

#### `routes/jobs.js`
- Jobs with nested tasks
- `GET /`: Returns jobs with task count via LEFT JOIN
- `GET /:id`: Returns job with all tasks (ordered by `task_order`)
- `POST /`: Creates job (sets `owner` to current user)
- `POST /pdf`: Generates a job summary PDF from the editor payload
- `PUT /:id`: Updates job
- `DELETE /:id`: Deletes job (cascades to tasks)

#### PDF Export Dependency
- Job Editor PDF export (`POST /api/jobs/pdf`) requires `pdfkit`

#### `routes/tasks.js`
- Removed; task CRUD is handled via `routes/jobs.js` (jobs contain nested tasks)

#### `routes/runs.js`
- Run history and management
- `GET /`: Lists runs with job name and last executed task name
  - Runs UI shows `scheduled_time` in Start Datetime when status is `scheduled`
- `GET /:id/logs`: Returns log file content for a run
- `POST /`: Creates new run (status: 'scheduled')
- `PUT /:id`: Updates run (sends email if status changes to 'aborted')
- `DELETE /:id`: Deletes run
- **Replay endpoints (server.js):**
  - `GET /api/runs/:id/replays` - List replay MP4 files (max 5)
  - `GET /api/runs/:id/replay/:file` - Serve a specific replay file
  - `GET /api/runs/:id/screenshots` - List error screenshots (max 5)
  - `GET /api/runs/:id/screenshot/:file` - Serve a specific screenshot file
  - Access is restricted to run owners/admins

#### `routes/files.js`
- File-based CRUD for allowed folders (`prompts/`, `ui_flows/`)
- **Endpoints:**
  - `GET /api/files?folder=prompts` - List files (paged)
  - `GET /api/files?folder=ui_flows` - List UI flows (paged)
  - `GET /api/files/:name?folder=prompts` - Read file content
  - `GET /api/files/:name?folder=ui_flows` - Read UI flow content
  - `POST /api/files` - Create file
  - `PUT /api/files/:name` - Update (and optionally rename) file
  - `DELETE /api/files/:name?folder=prompts` - Delete file
  - `DELETE /api/files/:name?folder=ui_flows` - Delete UI flow file

#### Prompts UI
- Prompts grid lists files from `prompts/`
- Edit modal exposes `system`, `instructions`, and `output_format` fields (saved back as JSON)
- Grid hides the `.json` extension; new names are normalized to lowercase with `_` and saved as `.json`

#### UI Flows UI
- UI Flows grid lists files from `ui_flows/`
- Edit modal allows raw JSON editing for Puppeteer flows
- Grid hides the `.json` extension; new names are normalized to lowercase with `_` and saved as `.json`
- Puppeteer flows download files to `logs/tmp` (runner sets the download directory)

#### `routes/engines.js`
- Engine configuration (Python, Bash, Node, Puppeteer, etc.)
- Important fields:
  - `name`: Display name (e.g., "Python", "Puppeteer")
  - `spawn`: Command to execute (e.g., `python3`, `bash`, `scripts/puppeteer-wrapper.sh`)
  - `description`: Optional documentation
- **Puppeteer Engine:**
  - Name: "Puppeteer"
  - Spawn: `scripts/puppeteer-wrapper.sh` (wrapper script that calls node + runner)
  - Tasks pass parameters: `ui_flows/flow.json` (just the JSON file; wrapper runs the runner)
  - Wrapper script internally executes: `node scripts/puppeteer-runner.js <json-file>`
  - This design allows multiple tasks to use different JSON files with same engine
  - See `scripts/README.md` for setup and usage

#### `routes/settings.js`
- Admin-only encrypted settings
- Uses AES-256-GCM encryption
- Key/value pairs stored in database

#### `routes/layouts.js`
- **Purpose:** CRUD operations for layout metadata
- **Key Endpoints:**
  - `GET /api/layouts` - List all layouts (paginated)
  - `POST /api/layouts` - Create layout record
  - `PUT /api/layouts/:id` - Update layout name/description
  - `DELETE /api/layouts/:id` - Drop table and delete layout record
- **Important:** Delete operation drops the associated dynamic table
- **Note:** The `layouts` table is required but not created in `db.js`; ensure your DB schema includes it.

#### `routes/dynamic-tables.js`
- **Purpose:** Excel/CSV import, dynamic table management, and unified CRUD API for engines
- **Audit Columns:** Dynamic tables include `created_date`, `modified_date`, `modified_by`
- **Key Functions:**
  - `sanitizeName()` - SQL injection prevention for table/column names
  - `inferColumnType()` - Auto-detect TEXT/INTEGER/REAL from data
  - `parseExcelFile()` - Extract headers, data, and types from Excel files (supports column renaming and deletion in preview)
  - `buildWhereClause()` - Build parameterized WHERE clauses from JSON
  - `handleSelect()` - Execute SELECT with joins, where, orderBy, groupBy
  - `handleInsert()` - Execute INSERT with type conversion
  - `handleUpdate()` - Execute UPDATE with WHERE clause
  - `handleDelete()` - Execute DELETE with required WHERE clause
- **UI Endpoints:**
  - `POST /api/dynamic-tables/upload` - Parse Excel file and return schema
  - `POST /api/dynamic-tables/create-table` - Create table with confirmed schema
  - `GET /api/dynamic-tables/:tableName` - Get table data (paginated)
  - `POST /api/dynamic-tables/:tableName/rows` - Add new row
  - `PUT /api/dynamic-tables/:tableName` - Update existing row
  - `DELETE /api/dynamic-tables/:tableName/:id` - Delete row by ID
- **Engine API (Unified CRUD):**
  - `POST /api/dynamic-tables/api/query` - Single endpoint for all CRUD operations
  - Accepts JSON with operation type (select/insert/update/delete) and parameters
  - Supports: WHERE conditions, JOINs (INNER/LEFT/RIGHT/FULL OUTER), ORDER BY, GROUP BY, LIMIT/OFFSET
  - Parameterized queries prevent SQL injection
  - Validates operators and join types
  - DELETE requires WHERE clause for safety
  - See DYNAMIC_TABLE_API.md for full documentation
- **Features:**
  - File upload with multer (max 10MB, .xlsx/.xls/.csv)
  - Automatic type inference with conservative defaults
  - Date detection and Unix epoch conversion
  - Boolean conversion (true/false → 1/0)
  - NaN/Infinity handling → NULL
  - Formula result extraction (not formula itself)
  - Full SQL flexibility through JSON structure
  - Safe for use by Puppeteer engines (no additional auth needed on same server)

#### `routes/users.js`
- Admin-only user management
- Approval workflow for new users
- Password hashing with Argon2

#### `routes/analytics.js`
- Dashboard statistics
- Endpoints used by the dashboard:
  - `GET /api/analytics/users` (users by day)
  - `GET /api/analytics/jobs` (jobs by day)
  - `GET /api/analytics/runs` (total runs in period)
  - `GET /api/analytics/runs/status` (run status counts)
  - `GET /api/analytics/runs-per-day` (runs by day, zero-filled)

### Frontend Files (`public/`)

#### `index.html`
- **Purpose:** SPA shell with placeholders for async components
- **Structure:**
  - Auth section: Login and signup forms
  - Main app: Sidebar navigation + content area
  - Dashboard content stays inline
  - Other pages use placeholders: `<div data-component="jobs">`, etc.
- **Modification Tips:**
  - Add new pages: Create a placeholder `<div id="new-page" class="page" data-component="new-page"></div>`
  - Put the actual markup in `public/components/new-page/view.html`
  - Keep modals inside the owning component for self-contained UI

#### `public/components/*/view.html`
- Each component owns its markup + modals
- Example path: `public/components/runs/view.html`
- Loaded asynchronously by the component loader in `app.js`

#### `app.js`
- **Purpose:** Frontend application logic (SPA routing, API client, UI rendering, component loader)
- **Key Functions:**

**Routing:**
```javascript
showPage(pageName)  // Hides all pages, shows requested page
showAuth()          // Shows login/signup forms
showApp()          // Shows main application
```

**API Client:**
```javascript
get(url)           // GET request
post(url, data)    // POST request
put(url, data)     // PUT request  
del(url)           // DELETE request
// All handle 401 redirects to login
```

**UI Rendering:**
```javascript
createDataGrid(containerId, columns, rows, actions)  // Renders responsive table
renderJobEditor(jobId)  // Renders job editor with nested tasks
openModal(modalId, titleColor)  // Opens modal with colored header
closeModal()  // Closes current modal
```

**Component Loader:**
- `loadUiComponents()` loads all components asynchronously
- `ensureComponentLoaded(name)` ensures a component is loaded before use
- Components emit `loading` and `loaded` events
- Errors emit `component-error` (banner + server log)

**Component Init Hooks:**
- `componentInit` maps component name → init function
- Use this to bind event listeners that rely on component DOM

**Page Loaders:**
- `loadDashboardCharts()`: Fetches analytics and renders charts
- `loadUsers()`: Admin user management grid
- `loadJobs()`: Job list with edit/delete actions
- `loadEngines()`: Engine configuration grid
- `exportJobPdf()`: Downloads a job summary PDF from the Job Editor
- `loadRuns()`: Run history with status pills, log viewer, job filter dropdown, and outcome chart (finished=100, error/aborted=0) with click-to-open logs
- Job Editor supports **Additional Notification Recipients** (semicolon-separated emails) to CC on run completion emails
- Job Editor supports **Send emails only on failures** to suppress success notifications
- `loadTasks()`: Task list (filtered by job if needed)

**Modification Tips:**
- Add new pages: create `public/components/<name>/view.html`, add to `uiComponentMap`, add a `show<Name>()` that awaits `ensureComponentLoaded`
- Add modals inside the owning component’s `view.html`
- Add per-component bindings in `componentInit`
- Grid columns: Edit arrays in `createDataGrid()` calls
- Status colors: Edit `statusColors` object
- Auto-refresh: Add `setInterval()` like runs page (line ~424)

#### `styles.css`
- **Purpose:** Application styling
- **Key Classes:**
  - `.page`: Hidden by default, shown via JavaScript
  - `.modal`: Overlay with centered content
  - `.modal-header`: Colored header (blue/green/red)
  - `.status-pill`: Colored badges for run/job status
- `.data-grid`: Responsive table with priority columns
- `.col-priority-1/2/3`: Responsive column hiding
- **Modification Tips:**
  - Add new status colors in `.status-pill.{status}` classes
  - Adjust responsive breakpoints in `@media` queries
  - Color scheme: Primary blue `#007bff`, success green `#28a745`, danger red `#dc3545`

#### `grid-configs.json`
- **Purpose:** Stores user column visibility preferences
- **Structure:** `{ "tableName": ["col1", "col2", ...] }`
- **Usage:** Loaded/saved via localStorage in `app.js`

#### Client Error Logging
- Frontend emits `component-error` events for component failures
- `POST /api/client-logs` logs client errors into `logs/server.log`
- Useful for monitoring async component failures in production

### Engine Scripts (`scripts/`)

This directory contains execution engine implementations that extend Perceptor's capabilities.

#### `scripts/puppeteer-runner.js`
- **Purpose:** Puppeteer engine for browser automation with video recording
- **Usage:** `node scripts/puppeteer-runner.js <path_to_flow.json>`
- **Key Features:**
  - Replays Chrome DevTools Recorder JSON files
  - Headless browser execution
  - Video recording (MP4 output with timestamps)
  - Detailed logging for debugging
  - Error screenshots on step failure
  - Graceful error handling (continues on failure)
  - Settings substitution via `{SETTING_KEY}` tokens in string values
  - Per-step timeout override for `waitForElement` using `timeoutMs`
- **Dependencies:** puppeteer, @puppeteer/replay, puppeteer-screen-recorder, ffmpeg
- **Configuration:**
  - Headless mode: `true` (line 66)
  - Timeouts: 15 seconds (lines 74-75)
  - Video FPS: 30, Quality: CRF 18
  - Step delay: 250ms for visual pacing
- **Output:**
  - When run via Perceptor: Files saved to `logs/run_<runId>_*`
  - Videos: `logs/run_<runId>_replay.mp4` (or `run_<runId>_replay_2.mp4`, etc.)
  - Error screenshots: `logs/run_<runId>_error-step-<N>.png` (or `run_<runId>_error-step-<N>_replay_2.png`, etc.)
  - Grouped with corresponding `logs/run_<runId>.log` file
  - Standalone runs: `replay-<timestamp>.mp4` and `error-step-<N>-<timestamp>.png` in project root
- **Environment Variables:**
  - `PERCEPTOR_RUN_ID`: Automatically set by scheduler for file naming
  - `PERCEPTOR_TASK_ID`: Task identifier
  - `PERCEPTOR_JOB_NAME`: Job name for context
- **Modification Tips:**
  - Change `headless: false` to see browser during debugging
  - Adjust timeouts for slower pages
  - Modify video quality via `videoCrf` (0-51, lower=better)
  - See `scripts/README.md` for full setup guide

#### `scripts/package.json`
- Separate dependency management for engine scripts
- Keeps main project dependencies clean
- Install with: `cd scripts/ && npm install`

#### `scripts/README.md`
- Complete setup and usage guide for Puppeteer engine
- Installation instructions
- Troubleshooting tips
- Example flows

#### `scripts/python-venv-wrapper.sh`
- Wrapper to run Python tasks using the repo venv at `python/.venv`
- Use as the engine spawn for Python scripts
- If the first argument is a bare filename, it is resolved under `python/`

#### Python AWS Defaults
- `textract.py` uses `AWS_BUCKET` and `AWS_REGION` from settings when flags are omitted
- `nova_lite.py` uses `AWS_REGION` from settings when `--region` is omitted
- Dependencies live in `python/requirements.txt`
- `textract.py` reads AWS credentials from encrypted settings (`AWS_KEY`, `AWS_SECRET`)
- `nova_lite.py` runs Bedrock Nova Lite with an input text file and prompts JSON, returning CSV output
- Prompt templates live in `prompts/` (bare filenames resolve there)

---

## Database Schema Details

### Core Tables

#### `users`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
username TEXT UNIQUE          -- Login name
password_hash TEXT            -- Argon2 hash
email TEXT                    -- For notifications
admin INTEGER DEFAULT 0       -- 0=regular, 1=admin
approved INTEGER DEFAULT 0    -- 0=pending, 1=approved
name TEXT                     -- Display name
picture TEXT                  -- Profile picture path (unused)
created_date INTEGER          -- Unix timestamp
modified_date INTEGER         -- Unix timestamp
modified_by INTEGER           -- FK to users.id
```

#### `jobs`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER               -- Creator (FK to users)
name TEXT                     -- Job name
description TEXT              -- Job description
owner INTEGER                 -- Owner (FK to users)
status TEXT DEFAULT 'enabled' -- 'enabled' or 'disabled'
additional_notification_recipients TEXT -- Semicolon-separated emails for CC
email_failures_only INTEGER DEFAULT 0   -- 1=send only on failure statuses
result TEXT                   -- Execution result (JSON)
created_date INTEGER
modified_date INTEGER
modified_by INTEGER
```
**CHECK constraint:** `status IN ('enabled', 'disabled')`

#### `tasks`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
job_id INTEGER                -- FK to jobs (CASCADE DELETE)
name TEXT                     -- Task name
description TEXT              -- Task description
engine_id INTEGER             -- FK to engines
parameters TEXT               -- JSON or space-separated args
output_to TEXT                -- Output file path (relative to logs/tmp or absolute)
max_retries INTEGER DEFAULT 0 -- Retry attempts after initial failure (0-10)
                              -- Total attempts = 1 + max_retries
                              -- Example: max_retries=3 → 4 total attempts
task_order INTEGER            -- Execution sequence (1, 2, 3...)
```

#### `engines`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
name TEXT                     -- Display name (e.g., "Python 3")
description TEXT              -- Documentation
spawn TEXT                    -- Command to execute (e.g., "python3")
created_date INTEGER
modified_date INTEGER
modified_by INTEGER
```

**Engine Configuration Guidelines:**

1. **Simple Engines** (Direct execution):
   - Spawn: Executable name (e.g., `python3`, `node`)
   - Task Parameters: Script path and arguments (e.g., `script.py arg1 arg2`)
   - Example: Python, Node.js, compiled binaries

2. **Complex Engines** (Require wrappers):
   - **Problem**: Shell commands with pipes/redirects can't be passed directly to spawn()
   - **Solution**: Use wrapper scripts that abstract the complexity
   - **Bash Commands**:
     - Engine spawn: `scripts/bash-wrapper.sh`
     - Task parameters: Just the command string (e.g., `ls -la | grep log`)
     - Wrapper handles: `-c` flag, quoting, and shell syntax
   - **Puppeteer**:
     - Engine spawn: `scripts/puppeteer-wrapper.sh`
     - Task parameters: JSON file path (e.g., `wikipedia-claude.json`)
     - Wrapper handles: Node execution, path resolution, video recording

**Why Wrappers?**
- `spawn(command, args)` doesn't support shell syntax (pipes, redirects, etc.)
- Users shouldn't need to understand spawn() limitations

**Database Query engine note:**
- The scheduler currently skips tasks when `engine.spawn` is empty, so keep a non-empty spawn value for the Database Query engine even though it uses a special handler.
- Wrappers provide a clean interface: one parameter = one command/file


#### `runs`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
job_id INTEGER                -- FK to jobs
start_datetime INTEGER        -- Unix timestamp
end_datetime INTEGER          -- Unix timestamp
last_task_executed_id INTEGER -- FK to tasks (last completed)
last_task_name TEXT           -- Stored task name for display stability
scheduled_time INTEGER        -- Unix timestamp for scheduling
status TEXT DEFAULT 'scheduled' -- See status flow below
result TEXT                   -- Error message or success info
additional_notification_recipients TEXT -- Semicolon-separated emails for CC
created_date INTEGER
modified_date INTEGER
modified_by INTEGER
```
**CHECK constraint:** `status IN ('scheduled', 'started', 'running', 'aborted', 'finished', 'error')`

**Status Flow:**
```
scheduled → started → running → finished/error/aborted
```
- `scheduled`: Created, waiting for scheduled_time
- `started`: Tasks enqueued, waiting for first task to execute
- `running`: First task executing
- `finished`: All tasks completed successfully
- `error`: A task failed
- `aborted`: Manually cancelled by user

#### `settings`
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
key TEXT UNIQUE               -- Setting name
value TEXT                    -- AES-256-GCM encrypted value stored as iv:authTag:ciphertext
created_date INTEGER
modified_date INTEGER
modified_by INTEGER
```

**Default Settings:**
- `LOG_SYNC_DELAY`: 300 (seeded by bootstrap script, encrypted) - Delay before reading run logs for emails
- Ensures log files are fully flushed to disk before email attachments are created
- Configurable via Settings UI for slower filesystems or network storage

### Foreign Key Relationships

```
users.id → jobs.user_id (creator)
users.id → jobs.owner (owner)
users.id → jobs.modified_by (audit)
jobs.id → tasks.job_id (CASCADE DELETE)
engines.id → tasks.engine_id
jobs.id → runs.job_id
tasks.id → runs.last_task_executed_id
users.id → runs.modified_by
```

---

## Task Retry Logic

Tasks support automatic retry on failure via the `max_retries` field.

### How Retry Counting Works

**Important**: `max_retries` specifies **additional attempts after initial failure**, not total attempts.

**Formula**: `Total Attempts = 1 (initial) + max_retries`

**Examples**:
```
max_retries: 0 → 1 total attempt  (no retries, fail immediately)
max_retries: 1 → 2 total attempts (initial + 1 retry)
max_retries: 3 → 4 total attempts (initial + 3 retries)
max_retries: 5 → 6 total attempts (initial + 5 retries)
```

### Log Output Format

Retry attempts are logged as `(Attempt X/Y)` where:
- **X** = Current attempt number (1-based)
- **Y** = Total possible attempts (1 + max_retries)

**Example Logs**:
```
Task #41 FAILED with exit code 1 (Attempt 1/4)  ← Initial failure
Retrying task in 5 seconds...
Task #41 FAILED with exit code 1 (Attempt 2/4)  ← First retry
Retrying task in 5 seconds...
Task #41 FAILED with exit code 1 (Attempt 3/4)  ← Second retry
Retrying task in 5 seconds...
Task #41 FAILED with exit code 1 (Attempt 4/4)  ← Third retry (final)
Task #41 FAILED after 4 attempts. Run terminated.
```

In this example:
- `max_retries: 3`
- Total attempts: 4 (1 initial + 3 retries)
- Task failed on all attempts → Run marked as ERROR

### Retry Behavior

1. **On Failure** (exit code ≠ 0):
   - Check if `current_retry_count < max_retries`
   - If yes: Wait 5 seconds, re-queue task with incremented counter
   - If no: Mark run as 'error', cancel remaining tasks

2. **On Success** (exit code = 0):
   - Clear retry counter
   - Continue to next task in job

3. **On Spawn Error**:
   - Same retry logic as failure
   - Retries help with transient PATH or permission issues

For complete documentation, see [TASK_RETRY_FEATURE.md](TASK_RETRY_FEATURE.md).

---

## Macro Substitution in Task Parameters

Task parameters support **macro substitution** to reference encrypted settings values, preventing hardcoded credentials in scripts.

### Macro Format

**Pattern**: `{MACRO_NAME}`
- Must be UPPERCASE with underscores
- Matches setting keys in the `settings` table
- Substituted at task execution time

**Examples**:
```
{API_KEY}              → Value from settings.key='API_KEY'
{DATABASE_PASSWORD}    → Value from settings.key='DATABASE_PASSWORD'
{GBM_CREDENTIAL_1}     → Value from settings.key='GBM_CREDENTIAL_1'
```

### How It Works

1. **Define Settings**: Add credentials to Settings table (Admin → Settings)
   ```sql
   INSERT INTO settings (key, value, encrypted) 
   VALUES ('API_KEY', 'sk_live_abc123', 1);
   ```

2. **Reference in Task**: Use macro in task parameters
   ```json
   {
     "name": "Fetch API Data",
     "parameters": "[\"script.py\", \"--key\", \"{API_KEY}\"]"
   }
   ```

3. **Execution**: Macro replaced before spawn
   ```bash
   # Task receives:
   python3 script.py --key sk_live_abc123
   ```

### Substitution Logic (scheduler.js)

```javascript
function substituteMacros(text) {
  // Pattern: {UPPERCASE_WITH_UNDERSCORES}
  const macroRegex = /\{([A-Z0-9_]+)\}/g;
  
  // For each macro found:
  // 1. Query: SELECT value FROM settings WHERE key = ?
  // 2. Replace: {MACRO_NAME} → actual_value
  // 3. Log: "Substituted {MACRO_NAME} with value from settings"
  // 4. If not found: Leave as-is, log warning
}
```

### Security Benefits

- ✅ No credentials in job definitions or scripts
- ✅ Centralized credential management
- ✅ Values stored encrypted (AES-256-GCM)
- ✅ Easy credential rotation
- ✅ Admin-only access to settings

### Common Use Cases

**API Authentication**:
```json
{"parameters": "[\"curl\", \"-H\", \"Auth: {API_TOKEN}\", \"https://api.com\"]"}
```

**Database Connections**:
```json
{"parameters": "backup.sh {DB_HOST} {DB_USER} {DB_PASSWORD}"}
```

**Cloud Credentials**:
```json
{"parameters": "[\"aws\", \"s3\", \"cp\", \"file\", \"{S3_BUCKET}\"]"}
```

### Error Handling

- **Macro Not Found**: Left as-is, warning logged
- **Empty Value**: Replaced with empty string
- **Database Error**: Macro not substituted, error logged

For complete documentation and examples, see [MACRO_SUBSTITUTION.md](MACRO_SUBSTITUTION.md).

---

## Key Conventions & Patterns

### 1. Timestamps
- Always use **Unix epoch seconds** (not milliseconds)
- JavaScript: `Math.floor(Date.now() / 1000)`
- SQLite: `strftime('%s', 'now')`
- Display: Convert to `YYYY-MM-DD HH:MM:SS` in frontend

### 2. Audit Trail
Most tables have:
```sql
created_date INTEGER
modified_date INTEGER
modified_by INTEGER  -- FK to users.id
```
Update `modified_date` and `modified_by` on every change.

### 3. Session-Based Auth
```javascript
// In routes:
function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

// Access current user:
const userId = req.session.userId;
```

### 4. Error Handling
```javascript
// Backend:
try {
  // database operation
  res.json({ success: true });
} catch (error) {
  console.error('Error:', error);
  res.status(500).json({ error: error.message });
}

// Frontend:
async function doSomething() {
  try {
    const data = await get('/api/endpoint');
    // handle success
  } catch (error) {
    alert('Error: ' + error.message);
  }
}
```

### 5. Modal Workflow
```javascript
// Open modal with color-coded header:
openModal('job-modal', 'blue');  // Create
openModal('job-modal', 'green'); // Edit
openModal('job-modal', 'red');   // Delete/Abort

// Close modal:
closeModal();
```

### 6. Grid Actions
```javascript
const actions = [
  { label: 'Edit', color: 'green', handler: editJob },
  { label: 'Delete', color: 'red', handler: deleteJob }
];
createDataGrid('jobs-grid', columns, rows, actions);
```

### 7. Task Execution
```javascript
// Tasks are executed via child_process.spawn():
const child = spawn(engine.spawn, args, {
  cwd: process.cwd(),
  env: process.env
});
```
- stdout/stderr captured in real-time
- Logged to console and file (`logs/run_{id}.log`)
- Exit code 0 = success, non-zero = error

// For parameters, you can use JSON format or plain text
// For **Output To**, enter a file name (e.g., `results.csv`) or an absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. The system logs the resolved absolute path and ensures the parent directory exists.

---

## Common Modification Scenarios

### Adding a New Database Column

1. **Edit `db.js`:**
```javascript
// Add migration
const currentVersion = db.pragma('user_version', { simple: true });
if (currentVersion < 6) {
  db.exec('ALTER TABLE jobs ADD COLUMN priority INTEGER DEFAULT 0');
  db.pragma('user_version = 6');
}
```

2. **Update routes:**
```javascript
// In routes/jobs.js POST/PUT:
const { name, description, priority } = req.body;
db.prepare('INSERT INTO jobs (..., priority) VALUES (?, ...)').run(..., priority);
```

3. **Update frontend:**
```javascript
// In app.js loadJobs():
const columns = ['id', 'name', 'description', 'priority', 'status'];
```

### Adding a New Page

1. **Add placeholder in `index.html`:**
```html
<div id="reports-page" class="page" style="display: none;" data-component="reports"></div>
```

2. **Add component view:**
- Create `public/components/reports/view.html` with your markup and modals.

3. **Add sidebar link:**
```html
<a href="#reports" onclick="showReports()">Reports</a>
```

4. **Wire the loader and show function in `app.js`:**
```javascript
// Add to uiComponentMap
reports: 'components/reports/view.html'

async function showReports() {
  await ensureComponentLoaded('reports');
  showPage('reports-page');
  loadReports();
}

async function loadReports() {
  const reports = await get('/api/reports');
  createDataGrid('reports-grid', columns, reports, actions);
}
```

5. **Add backend route:**
```javascript
// routes/reports.js
router.get('/', (req, res) => {
  const reports = db.prepare('SELECT * FROM reports').all();
  res.json(reports);
});
```

5. **Mount route in `server.js`:**
```javascript
app.use('/api/reports', require('./routes/reports'));
```

### Adding a New Status to Runs

1. **Update CHECK constraint in `db.js`:**
```sql
status TEXT DEFAULT 'scheduled' 
  CHECK(status IN ('scheduled', 'started', 'running', 'aborted', 'finished', 'error', 'paused'))
```

2. **Add color in `app.js`:**
```javascript
const statusColors = {
  // ... existing colors
  paused: '#6c757d'
};
```

3. **Add CSS in `styles.css`:**
```css
.status-pill.run-paused {
  background-color: #6c757d;
  color: white;
}
```

4. **Add logic in `scheduler.js`:**
```javascript
if (run.status === 'paused') {
  console.log(`[Runner] Run #${task.runId} is paused. Skipping task.`);
  return;
}
```

### Adding Email Notifications for New Events

1. **Create email function in `emailer.js`:**
```javascript
async function sendJobCreatedEmail(jobId, jobName, ownerEmail) {
  // Similar to sendRunCompletionEmail()
}

module.exports = {
  sendRunCompletionEmail,
  sendJobCreatedEmail
};
```

2. **Call in appropriate route:**
```javascript
// In routes/jobs.js POST:
const { sendJobCreatedEmail } = require('../emailer');

router.post('/', async (req, res) => {
  // ... create job
  const owner = db.prepare('SELECT email FROM users WHERE id = ?').get(ownerId);
  sendJobCreatedEmail(jobId, name, owner.email).catch(console.error);
  res.json({ success: true });
});
```

---

## Testing & Debugging

### Manual Testing Workflow

1. **Start server:** `npm start`
2. **Open browser:** https://localhost:3000
3. **Create admin:** Sign up with username "admin"
4. **Create engine:** Add "Python 3" with spawn command `python3`
5. **Create job:** Add job with multiple tasks
6. **Schedule run:** Set scheduled time to near future
7. **Monitor:** Watch server logs and check runs page
8. **Verify logs:** Open run log viewer modal
9. **Check email:** If SMTP configured, verify email received

### Common Debugging Points

**Database queries:**
```bash
sqlite3 perceptor.db
.mode column
.headers on
SELECT * FROM runs WHERE status = 'error';
.quit
```

**Server logs:**
- `[Recovery]` - Crash recovery on startup
- `[Scheduler]` - Job scheduling (10s interval)
- `[Runner]` - Task execution (5s interval)
- `[Email]` - Email sending status

**Frontend console:**
```javascript
// In browser console:
localStorage.getItem('gridConfigs')  // Check saved column configs
sessionStorage  // Check session data
```

**Check process:**
```bash
ps aux | grep "node.*server.js"
lsof -ti:3000  # Check what's using port 3000
```

### Common Issues

**Port in use:**
```bash
lsof -ti:3000 | xargs kill -9
npm start
```

**Database locked:**
- Ensure only one server instance is running
- Check for hanging SQLite connections
- Restart server: Ctrl+C, then `npm start`

**Tasks not executing:**
- Check run status (should be 'running')
- Verify engine `spawn` command is correct
- Check task `engine_id` is not null
- Look for errors in server logs

**Email not sending:**
- In development: Check http://localhost:1080 for sent emails
- Verify maildev is running (started automatically with `npm start`)
- In production: Verify `.env` file exists with correct SMTP settings
- Check server logs for `[Email]` errors
- SMTP connection failures are logged but don't stop run completion

---

## VS Code Integration Tips

### Recommended Extensions
- **SQLite Viewer:** View database contents directly in VS Code
- **REST Client:** Test API endpoints without leaving editor
- **ESLint:** Code quality for JavaScript
- **Prettier:** Code formatting

### Workspace Settings (`.vscode/settings.json`)
```json
{
  "files.exclude": {
    "node_modules": true,
    "perceptor.db": false,
    "logs": false
  },
  "search.exclude": {
    "node_modules": true,
    "logs": true
  }
}
```

### Useful VS Code Features

**Multi-cursor editing:**
- Select word → Cmd+D (Mac) / Ctrl+D (Win) to select next occurrence
- Useful for batch renaming across files

**Search across files:**
- Cmd+Shift+F (Mac) / Ctrl+Shift+F (Win)
- Use regex: `status = ['"].*['"]` to find all status assignments

**Go to definition:**
- Cmd+Click (Mac) / Ctrl+Click (Win) on function name
- Navigate between frontend and backend easily

**Integrated terminal:**
- Run `npm start` directly in VS Code
- Multiple terminals for server + manual testing

---

## AI Assistant Guidelines

When working with this codebase:

### ✅ DO:
- Read existing patterns before implementing new features
- Update both frontend and backend when adding features
- Test database changes with migrations (don't break existing data)
- Follow naming conventions (camelCase for JS, snake_case for SQL)
- Add audit trail fields (created_date, modified_date, modified_by)
- Log errors with context: `console.error('[Module] Error:', error)`
- Use transactions for multi-step database operations
- Close file streams and clean up resources
- Send email notifications for important events
- Update README.md when adding major features

### ❌ DON'T:
- Use frameworks (React, Vue, etc.) - keep it vanilla JS
- Use async database operations (better-sqlite3 is synchronous)
- Store passwords in plain text
- Skip CHECK constraints on enum fields
- Forget to call `requireAuth()` middleware on protected routes
- Leave TODO comments without implementing or filing an issue
- Break existing API contracts (versioning not implemented)
- Use milliseconds for timestamps (always seconds)

### 🔍 When Unsure:
- Search for similar implementations in the codebase
- Check how other routes/pages handle similar patterns
- Look at existing migrations in `db.js`
- Review error handling in `scheduler.js`
- Examine modal patterns in the relevant component `view.html`

---

## Quick Reference Commands

```bash
# Start server (includes scheduler + SMTP server)
npm start

# Database management
sqlite3 perceptor.db
.schema users
SELECT * FROM runs WHERE status = 'error';
.quit

# Reset database (DESTRUCTIVE)
rm perceptor.db logs/*.log
npm start

# Check running processes
ps aux | grep node
lsof -ti:3000

# Git workflow
git checkout -b feature/new-feature
git add .
git commit -m "Add new feature"
git push origin feature/new-feature

# Email testing (built-in)
npm start  # Automatically starts maildev SMTP server
# View sent emails at http://localhost:1080
# SMTP runs on localhost:1025 (configured by default)
```

---

## Recent Improvements & Bug Fixes

### Performance Optimizations
- **Scheduler Polling**: Reduced from 60s to 10s for faster job pickup
- **Task Queue**: 5-second processing interval for responsive execution

### Email System Enhancements
- **Development Mode**: Automatic maildev startup when `SMTP_HOST=localhost`
- **Production Mode**: External SMTP configuration via `.env` file
- **Log Synchronization**: Configurable `LOG_SYNC_DELAY` setting (default 300ms)
- **Duplicate Prevention**: Added `errorHandled` flag to prevent race conditions
- **Async Event Handlers**: Made `child.on()` callbacks async for proper await support

### Bug Fixes
- **Args Hoisting**: Fixed `ReferenceError` by moving `args` declaration before usage in `executeTask()`
- **Recovery Logic**: Added check to mark runs with 0 tasks as finished during recovery
- **Task Numbering**: Fixed off-by-one display (now shows Task #1/2 instead of Task #0/2)
- **Missing Log Content**: Added Promise-based stream closing with configurable delay
- **401 Redirects**: All API functions now automatically redirect to login on unauthorized

### Configuration Improvements
- **LOG_SYNC_DELAY**: Now a database setting (configurable via Settings UI)
- **Conditional Startup**: `start.js` conditionally starts maildev based on SMTP_HOST
- **Environment Security**: `.env` file gitignored to prevent credential leaks

---

## Next Steps for Your AI Assistant

After providing this document to your AI assistant (Claude 4.5):

1. **Ask it to summarize the architecture** in its own words
2. **Request it to identify key files** for specific tasks
3. **Have it explain the data flow** for a run execution
4. **Test with small modifications** (add a column, change a color)
5. **Graduate to larger features** (new entity type, new page)

Example prompt:
```
I'm working on the Perceptor project. I've shared TRAINING.md with you.
Please summarize the architecture and tell me which files I'd need to
modify to add a "priority" field to jobs that affects scheduling order.
```

---

## Support & Resources

- **README.md:** Installation and quick start
- **JOB_EDITOR_GUIDE.md:** Detailed job editor documentation
- **Database schema:** Run `.schema` in sqlite3 CLI
- **API testing:** Use browser DevTools Network tab or REST Client extension
- **Code search:** Use VS Code's "Find in Files" (Cmd+Shift+F)

---

*This training document is maintained alongside the codebase. Update it when making significant architectural changes.*
