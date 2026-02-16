# Perceptor MVP

A full-stack web application for managing jobs with nested task workflows, user management, and system configuration. Built with Node.js, Express, and SQLite.

## Table of Contents

- [Quick Start Guide](#quick-start-guide)
- [Architecture Overview](#architecture-overview)
- [Dependencies](#dependencies)
- [Database Schema](#database-schema)
- [Email Notifications](#email-notification-configuration)
- [Excel Import Feature](#excel-import-feature)
- [Project Structure](#project-structure)
- [Troubleshooting](#troubleshooting)

## Dependencies

### Backend Dependencies

All dependencies are installed via `npm install`:

| Package | Version | Purpose |
|---------|---------|---------|
| **express** | ^4.18.2 | Web framework and API server |
| **better-sqlite3** | ^8.7.0 | Synchronous SQLite database driver |
| **argon2** | ^0.30.3 | Secure password hashing |
| **express-session** | ^1.17.3 | Session management for authentication |
| **cookie-parser** | ^1.4.6 | Parse cookies from HTTP requests |
| **body-parser** | ^1.20.2 | Parse JSON request bodies |
| **nodemailer** | ^7.0.12 | Email notifications for run completion |
| **dotenv** | ^17.2.3 | Environment variable management |
| **xlsx** | ^0.18.5 | Excel file parsing and data extraction |
| **multer** | ^1.4.5-lts.1 | Multipart form data handling for file uploads |

### System Requirements

- **Node.js**: v14.0.0 or higher
- **npm**: v6.0.0 or higher  
- **SQLite3**: For database CLI access (optional but recommended)
- **Git**: For cloning the repository

### Optional Tools

- **Mailhog** or similar SMTP testing server for email development
- **curl** or **Postman** for API testing
- **FFmpeg**: Required for Puppeteer engine video recording

### Optional Engines

The system supports pluggable execution engines:

- **Puppeteer Engine**: Chrome DevTools Recorder playback with video capture

### PDF Export Dependency
- **pdfkit** is required for Job Editor PDF export (`POST /api/jobs/pdf`)
  - See [scripts/README.md](scripts/README.md) for setup instructions
  - Requires: Node.js, Puppeteer, FFmpeg
  - Records browser automation flows with MP4 output

## Architecture Overview

### System Components

**Backend (Node.js + Express)**
- RESTful API with route-based organization
- Session-based authentication with server-side storage
- SQLite database with better-sqlite3 for synchronous operations
- Argon2 password hashing for security
- AES-256-GCM encryption for sensitive settings
- Nodemailer for email notifications

**Frontend (Vanilla JavaScript)**
- Single-page application (SPA) with client-side routing
- Dynamic UI rendering without frameworks
- Real-time chart visualization with Chart.js
- Responsive datagrids with search and filtering

**Database (SQLite)**
- Relational schema with foreign key constraints
- Audit trail on all major tables (created_date, modified_date, modified_by)
- Cascade delete for parent-child relationships (jobs → tasks)
- Enum constraints for controlled vocabularies (job status)

**Task Scheduler**
- Background processing integrated into main server
- 10-second polling for scheduled runs (configurable)
- 5-second task queue processing
- Automatic crash recovery on server restart
- Configurable log sync delay (LOG_SYNC_DELAY setting) for reliable email attachments
- **Task retry functionality**: Configurable retry attempts (0-10) with 5-second delay between retries

### Application Flow

1. **Authentication Layer**: Users sign up → admin approves → users gain access
2. **Job Management**: Jobs contain ordered tasks → tasks define work to be done
3. **Processing**: Background runner picks up enabled jobs → executes tasks → stores results
4. **Monitoring**: Dashboard shows real-time statistics → users view job results

### Key Features

- **Recurring Runs**: Schedule jobs to repeat automatically at minute/hour/day/week intervals (repeats on success or error; aborted runs do not repeat; next run is scheduled from the current run’s `scheduled_time`, falling back to `start_datetime`/`now` when missing). Repeat value is validated in the UI to be at least 1. See [REPEAT_RUNS_FEATURE.md](REPEAT_RUNS_FEATURE.md).
- **Task Retry Logic**: Automatically retry failed tasks with configurable retry counts
  - Note: `max_retries=3` means 4 total attempts (1 initial + 3 retries)
-  - **Excel Import & Data Management**: Upload Excel/CSV files to create dynamic tables with full CRUD operations (see [EXCEL_IMPORT_FEATURE.md](EXCEL_IMPORT_FEATURE.md))
    - Automatic type detection and schema preview
    - Rename or delete columns directly in the preview modal before creating the table
    - Row-level add, edit, and delete operations
    - Paginated data views with search and horizontal scrolling
    - **Database Query Engine**: Dedicated engine for executing SQL queries using JSON syntax
      - Simply paste JSON query in task parameters
      - (Recommended) Set the `output_to` field to a file name (e.g., `results.csv`) or absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. The system logs the resolved absolute path and ensures the parent directory exists.
      - No coding required - just configure and run
      - Results appear directly in run logs and, if set, in the output file as CSV
    - **Engine Integration**: Unified JSON API for custom Puppeteer scripts
    - Full SQL flexibility (SELECT with JOINs, WHERE, GROUP BY, ORDER BY)
    - See [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md) for engine API documentation
    - See [TASK_RETRY_FEATURE.md](TASK_RETRY_FEATURE.md) for complete documentation
- **Macro Substitution**: Reference encrypted settings in task parameters using `{MACRO_NAME}` format
  - Eliminates hardcoded credentials in scripts
  - See [MACRO_SUBSTITUTION.md](MACRO_SUBSTITUTION.md) for complete documentation
- **Email Notifications**: Automatic notifications on run completion with log attachments
- **Crash Recovery**: Interrupted runs automatically resume from last completed task on server restart
- **Pluggable Engines**: Support for multiple execution engines (Bash, Python, Puppeteer, etc.)

## Project Structure

```
/
├── server.js              # Express HTTPS app & API routes setup
├── start.js               # Conditional startup script (maildev or production)
├── scheduler.js           # Task scheduler + queue runner
├── db.js                  # Database schema & ALTER-based migrations
├── emailer.js             # Email notification system
├── runner.js              # Legacy runner (not used by scheduler)
├── package.json           # Dependencies & npm scripts
├── routes/
│   ├── auth.js           # Authentication endpoints
│   ├── users.js          # User management (admin)
│   ├── jobs.js           # Job CRUD with nested tasks
│   ├── engines.js        # Engine management
│   ├── settings.js       # Encrypted settings (admin)
│   ├── runs.js           # Job execution history
│   ├── analytics.js      # Dashboard statistics
│   ├── layouts.js        # Layout metadata
│   ├── dynamic-tables.js # Excel upload & dynamic table CRUD
│   └── files.js          # File-based CRUD for prompts/ui_flows
├── public/
│   ├── index.html        # SPA shell with component placeholders
│   ├── app.js            # Frontend logic, routing, component loader
│   ├── styles.css        # Global styles
│   └── grid-configs.json # Datagrid column configurations
│   └── components/       # Async-loaded UI components (see below)
├── python/               # Python task scripts and venv
├── prompts/              # JSON prompt templates for LLM tasks
├── ui_flows/             # Puppeteer flow JSON files
└── static/               # Static assets (if any)
```

## Database Schema

The system uses SQLite with a relational schema emphasizing referential integrity and audit trails.

### Core Tables

#### `users`
Primary entity for authentication and authorization.

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password_hash TEXT,              -- Argon2 hash
  email TEXT,                      -- Validated format
  admin INTEGER DEFAULT 0,         -- 0=regular, 1=admin
  approved INTEGER DEFAULT 0,      -- 0=pending, 1=approved
  name TEXT,                       -- Display name
  picture TEXT,                    -- Profile picture path
  created_date INTEGER,            -- Unix epoch
  modified_date INTEGER,           -- Unix epoch
  modified_by INTEGER              -- FK to users.id
);
```

**Business Rules:**
- Username must be unique
- Only approved users can log in
- Admin users have access to all features
- Password is never stored in plain text
- Self-referencing foreign key for audit trail

#### `jobs`
Container for ordered task workflows with status control.

```sql
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,                 -- FK to users.id (creator)
  name TEXT NOT NULL,              -- Required field
  description TEXT,
  owner INTEGER,                   -- FK to users.id (assigned owner)
  status TEXT DEFAULT 'enabled' 
    CHECK(status IN ('enabled', 'disabled')),
  additional_notification_recipients TEXT, -- Semicolon-separated emails for CC
  email_failures_only INTEGER DEFAULT 0,   -- Send emails only on failure statuses
  result TEXT,                     -- JSON output from execution
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (owner) REFERENCES users(id)
);
```

**Business Rules:**
- Only 'enabled' jobs can be scheduled by the runner
- Owner can differ from creator (user_id vs owner)
- Result field stores JSON execution output
- Status is constrained by CHECK to prevent invalid values

#### `tasks`
Individual work units that belong to jobs, executed in order.

```sql
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER,                  -- FK to jobs.id
  name TEXT,
  description TEXT,
  agent TEXT,                      -- Processing agent name
  parameters TEXT,                 -- JSON configuration
  output_to TEXT,                  -- Output file path (was output_dir)
  max_retries INTEGER DEFAULT 0,
  task_order INTEGER,              -- Execution sequence
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);
```

**Business Rules:**
- Tasks cannot exist without a parent job (ON DELETE CASCADE)
- task_order determines execution sequence
- parameters stores JSON for agent configuration
- Deleting a job automatically deletes all child tasks
- The `output_to` field specifies the output file path for task results. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. This replaces the previous `output_dir` field. All API calls and documentation now use `output_to`.

#### `engines`
Configuration for GBM processing engines.

```sql
CREATE TABLE engines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  description TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
);
```

#### `settings`
Encrypted key-value store for system configuration (admin-only).

```sql
CREATE TABLE settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  value TEXT,                      -- AES-256-GCM encrypted
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
);
```

**Business Rules:**
- Values are encrypted at rest using AES-256-GCM
- Only admin users can read/write settings
- Key must be unique across the system

**Default Settings:**
- `LOG_SYNC_DELAY`: 300 (milliseconds) - Delay before reading run logs for email attachments

### Relationships### Relationships

```
users (1) ──< (N) jobs [user_id]     # User creates many jobs
users (1) ──< (N) jobs [owner]       # User owns many jobs
jobs  (1) ──< (N) tasks              # Job contains many tasks (cascade delete)
users (1) ──< (N) users [modified_by] # Self-referencing audit trail
```

## Quick Start Guide

### Prerequisites

- **Node.js** (v14 or higher) and npm
- **SQLite3** (for database management)
- **Git** (to clone the repository)

### Installation Steps

1. **Clone the repository:**
   ```bash
   git clone <repository-url>
   cd "Perceptor VS"
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **(Optional) Bootstrap the database:**
   ```bash
   npm run bootstrap-db
   ```
   This creates `perceptor.db` with the system tables and seeds basic settings (encrypted with `ENCRYPTION_KEY`). If the DB already exists, the script exits without making changes.

4. **Create the admin user:**
   
   The database is automatically created when you start the server, but you need to create an admin account first:
   
   ```bash
   # Start the server to initialize the database
   npm start
   ```
   
   In another terminal, create the admin user using SQLite CLI:
   ```bash
   sqlite3 perceptor.db
   ```
   
   Then run these SQL commands:
   ```sql
   INSERT INTO users (username, password_hash, email, admin, approved, name, created_date, modified_date)
   VALUES (
     'admin',
     '$argon2id$v=19$m=65536,t=3,p=4$PLACEHOLDER',
     'admin@gbm.com.mx',
     1,
     1,
     'Administrator',
     strftime('%s', 'now'),
     strftime('%s', 'now')
   );
   
   -- View the created user
   SELECT * FROM users;
   
   -- Exit SQLite
   .quit
   ```
   
   **Note:** The password_hash above is a placeholder. You'll need to set the actual password through the UI:
   - Stop the server (Ctrl+C)
   - Restart: `npm start`
   - Go to https://localhost:3000 (self-signed cert)
   - Click "Sign Up" and create a user named "admin"
   - The system will automatically approve and grant admin privileges to this user

   **Alternative (simpler):** Just start the server and sign up with username "admin" - the system auto-approves it!

5. **Change the admin password (recommended):**
   
   After signing in with your admin account:
   - Click on **"Users"** in the sidebar
   - Find the admin user in the list
   - Click the **edit icon** (pencil) next to the admin user
   - In the edit modal, enter a new password in the **"Password"** field
   - Leave the field empty if you don't want to change the password
   - Click **"Update"** to save
   
   **Note:** The password field in the edit form only updates the password when you enter a new value. Leaving it empty keeps the current password unchanged.

6. **Start the application:**
   ```bash
   npm start
   ```
   
   This starts:
   - Main server on port 3000 over HTTPS (requires `server.key` and `server.cert` in the project root)
   - Built-in SMTP server on port 1025 (for email notifications)
   - Email web interface on port 1080 (view sent emails)

7. **Access the application:**
   ```
   Main app:  https://localhost:3000
   Email UI:  http://localhost:1080
   ```

### First Time Setup Checklist

- [ ] Clone repository
- [ ] Run `npm install`
- [ ] Start server with `npm start`
- [ ] Sign up with username "admin" (auto-approved)
- [ ] Change admin password via Users page
- [ ] Create at least one Engine (e.g., Python, Bash, Node, Puppeteer)
- [ ] Create a Job with Tasks
- [ ] Configure SMTP for email notifications (optional)

## Setting Up Execution Engines

Engines define how tasks are executed. Create engines via the **Engines** page in Perceptor.

### Simple Engines (Direct Execution)

These engines execute files directly without special handling:

| Engine | Spawn Command | Task Parameters Example | Use Case |
|--------|---------------|------------------------|----------|
| **Python** | `python3` | `script.py arg1 arg2` | Python scripts, data processing |
| **Node.js** | `node` | `app.js --port 3000` | JavaScript execution |

**How it works:**
- Perceptor calls: `spawn("python3", ["script.py", "arg1", "arg2"])`
- User only needs to know: Put the script path and arguments in the task parameters

**Python venv wrapper (recommended):**
- Use `scripts/python-venv-wrapper.sh` as the engine spawn.
- Keep dependencies in `python/requirements.txt`.
- Create venv at `python/.venv`.
- If the first parameter is a bare filename, the wrapper resolves it under `python/`.
- For `textract.py`, set encrypted settings `AWS_KEY` and `AWS_SECRET` (requires `ENCRYPTION_KEY` for decryption).
- `textract.py` defaults `AWS_BUCKET` and `AWS_REGION` from settings if flags are omitted.
- `nova_lite.py` runs Bedrock Nova Lite using an input text file and prompts JSON to produce CSV output.

### Complex Engines (Wrapper-Based)

These engines require wrapper scripts to handle shell syntax, quoting, or special features:

#### Bash Engine (Shell Commands)

**Setup:**
1. Wrapper already exists: `scripts/bash-wrapper.sh`
2. Create engine in UI:
   - **Name**: `Bash`
   - **Spawn**: `scripts/bash-wrapper.sh`
   - **Description**: Execute shell commands with full bash syntax support

**Usage:**
- **Task Parameters**: Just write the command as you would in terminal
- **Examples**:
  - `ls -la | grep log`
  - `rm ~/Downloads/*.pdf`
  - `echo "Hello" && date`
  - `find . -name "*.txt" | wc -l`

**Why use wrapper?**
- Direct spawn can't handle pipes (`|`), redirects (`>`), or glob patterns (`*`)
- Wrapper abstracts this complexity - users write normal bash commands

#### Puppeteer Engine (Browser Automation)

**Setup:**
1. **Install Puppeteer dependencies:**
   ```bash
   cd scripts/
   npm install --legacy-peer-deps
   ```

2. **Install FFmpeg** (required for video recording):
   ```bash
   # macOS
   brew install ffmpeg
   
   # Ubuntu/Debian
   sudo apt-get install ffmpeg
   ```

3. **Create Puppeteer engine in Perceptor:**
   - Go to **Engines** page
   - Click **New Engine**
   - Name: `Puppeteer`
   - Spawn: `scripts/puppeteer-wrapper.sh`
   - Description: `Chrome DevTools Recorder playback with video`

4. **Create a task using Puppeteer:**
   - Engine: `Puppeteer`
  - Parameters: `ui_flows/your-flow.json`
- Each task can run a different JSON file using the same engine
- Task parameters should be just the JSON file path (the wrapper already runs the runner script)

**Database Query engine note:**
- The scheduler skips tasks when `engine.spawn` is empty, so keep a non-empty spawn value for the Database Query engine even though it uses a special handler.
- `upload` operation imports a CSV from `logs/tmp/` (headers ignored, schema order assumed).
- Upload ignores identity/PK columns when matching CSV schema.

5. **Record a flow:**
   - Open Chrome DevTools (F12) → **Recorder** tab
   - Record your browser interactions
   - Export as JSON to `scripts/` directory
   - **⚠️ Important:** Rename files to remove spaces (e.g., `my-flow.json` not `my flow.json`)

**Important Notes:**
- **File naming:** JSON filenames must not contain spaces. Use hyphens or underscores instead.
  - ✅ Good: `wikipedia-search.json`, `user_login.json`
  - ❌ Bad: `wikipedia search.json`, `user login.json`
- **Why:** The parameter parser splits on spaces, causing files with spaces to be interpreted as multiple arguments.
- **Per-step timeout:** For long waits, add `timeoutMs` to a `waitForElement` step (e.g., `30000` for 30s).

**See [scripts/README.md](scripts/README.md) for detailed documentation.**

## Email Notification Configuration

The system sends email notifications to job owners when runs complete (finished, error, or aborted).
Jobs can define **Additional Notification Recipients** (semicolon-separated emails) to be CC'ed on run result emails.
Jobs can also enable **Send emails only on failures** to suppress success notifications.

### Development Mode (Default)

An SMTP server is **automatically started** when you run `npm start`:
- **SMTP Server:** `localhost:1025` (for sending emails)
- **Web Interface:** http://localhost:1080 (to view sent emails)
- **No configuration needed** - works out of the box!

View all sent emails in the web interface at http://localhost:1080

### Production Mode

1. **Copy the example environment file:**
   ```bash
   cp .env.example .env
   ```

2. **Edit `.env` with your SMTP settings:**
   ```
   SMTP_HOST=smtp.your-server.com
   SMTP_PORT=587
   SMTP_USER=your-smtp-username
   SMTP_PASS=your-smtp-password
   BASE_URL=https://your-perceptor-url.com
   ```

3. **Email behavior:**
   - Sender: `no-reply@gbm.com.mx`
   - Recipients: Job owner's email address (from users table)
   - Content: Run status, job name, run ID, and complete run log
   - Link: Direct link to runs page (requires login)
   - Triggers: Run finishes successfully, fails with error, or is manually aborted

4. **Advanced Settings:**
   - **LOG_SYNC_DELAY**: Configurable via Settings UI (default: 300ms)
   - Purpose: Delay before reading log files to ensure they're fully written to disk
   - Adjust this value if emails contain incomplete logs on slower filesystems

## Excel Import Feature

The system includes a powerful Excel import feature that allows users to upload Excel files and automatically create SQLite tables from the data. This feature is available through the Layouts menu.

### Key Features
- **Drag-and-drop Excel Upload**: Support for .xlsx, .xls, and .csv files (max 10MB)
- **Automatic Type Detection**: Smart inference of column types (TEXT, INTEGER, REAL)
- **Preview & Adjust**: Review detected schema and modify column types before import
- **Layouts Registry**: Central tracking of all dynamically created tables
- **Data Grid View**: Paginated viewing of imported table data
- **Audit Columns**: Dynamic tables include `created_date`, `modified_date`, `modified_by`

### Quick Start
1. Login
2. Click the Layouts menu item (grid icon with 4 squares)
3. Click the + button to upload an Excel file
4. Enter a layout name and optional description
5. Drag-and-drop or browse for your Excel file
6. Click Preview to see the detected schema
7. Adjust column types if needed
8. Click Create Table to import the data

For complete documentation, see [EXCEL_IMPORT_FEATURE.md](EXCEL_IMPORT_FEATURE.md)
Note: the Excel import pipeline expects a `layouts` table; this table is not created in `db.js`, so ensure your existing database schema includes it.

## Project Structure

```
/
├── server.js              # Express app with integrated scheduler
├── start.js               # Conditional startup script (maildev or production)
├── scheduler.js           # Task queue processor (5s interval)
├── db.js                  # Database schema & ALTER-based migrations
├── emailer.js             # Email notification system
├── package.json           # Dependencies & npm scripts
├── perceptor.db           # SQLite database (auto-created)
├── .env                   # SMTP configuration (gitignored)
├── logs/                  # Run logs directory (auto-created)
│   └── run_*.log         # Per-run log files
├── uploads/               # Temporary Excel upload storage (auto-created)
├── routes/
│   ├── auth.js           # Authentication endpoints
│   ├── users.js          # User management (admin)
│   ├── jobs.js           # Job CRUD with nested tasks
│   ├── engines.js        # Engine management
│   ├── settings.js       # Encrypted settings (admin)
│   ├── runs.js           # Job execution history
│   ├── analytics.js      # Dashboard statistics
│   ├── layouts.js        # Layout metadata CRUD
│   ├── dynamic-tables.js # Excel upload & table creation
│   └── files.js          # File-based CRUD for prompts/ui_flows
├── public/
│   ├── index.html        # SPA shell with component placeholders
│   ├── app.js            # Frontend logic, routing, component loader
│   ├── styles.css        # Application styles
│   └── grid-configs.json # Column visibility configs
│   └── components/       # Async-loaded UI components
├── python/               # Python task scripts and venv
├── prompts/              # JSON prompt templates for LLM tasks
├── ui_flows/             # Puppeteer flow JSON files
└── static/               # Static assets
```

## Troubleshooting

### Database Issues

**Reset the database:**
```bash
rm perceptor.db
npm start  # Will recreate tables
```

**View database contents:**
```bash
sqlite3 perceptor.db
.tables
SELECT * FROM users;
.quit
```

### Port Already in Use

If port 3000 is in use:
```bash
lsof -ti:3000 | xargs kill -9
npm start
```

### Email Not Sending

- Check `.env` file exists and has correct SMTP settings
- Test SMTP connection: `telnet localhost 25` (or your SMTP host)
- Check server logs for email errors
- For development, use Mailhog or similar SMTP testing tool

## Local HTTPS with Nginx (Mac mini / internal)

If you're deploying on a local Mac (e.g., Mac mini) and want HTTPS without browser warnings, use Nginx as a reverse proxy with a locally trusted certificate:

- Script: `tools/install_nginx.sh`
  - Installs `nginx` and `mkcert`
  - Creates a trusted cert for `perceptor.internal`
  - Configures Nginx to proxy `https://perceptor.internal` → `https://localhost:3000`

After running the script, make sure `perceptor.internal` resolves to the Mac mini (DNS or `/etc/hosts`), then start Perceptor with `npm start`.

## Frontend Architecture

### Single Page Application (SPA)

The frontend is built without frameworks, using vanilla JavaScript with a simple routing system.

**File: `public/index.html`**
- SPA shell with placeholders (`data-component`) for async-loaded sections
- Auth forms (login, signup)
- Main application shell (header, sidebar, content area)
- Dashboard stays inline; other sections load via `public/components/*/view.html`

**File: `public/app.js`**
- Client-side router: `showPage(pageName)` toggles visibility
- API client: `get()`, `post()`, `put()`, `del()` with session handling
- Dynamic UI rendering: `createDataGrid()` generates tables from data
- Job editor: `renderJobEditor()` manages nested task UI
- Modal management: `openModal()`, `closeModal()` with color-coded headers
- Chart initialization with Chart.js for dashboard

**File: `public/styles.css`**
- Global styles: 13px font size, #333 dark theme
- Responsive design with media queries (900px, 600px breakpoints)
- Component styles: modals (10px border-radius), pills, buttons
- Datagrid styles with column priority classes
- Job editor card-based layout

### Key Frontend Components

#### Datagrid System
```javascript
createDataGrid(container, data, onEdit, onDelete, visibleColumns)
```
- Generates HTML table from JSON data
- Search input with real-time filtering
- Responsive column collapse (priority-1, priority-2, priority-3)
- Inline edit/delete buttons with SVG icons
- Special rendering for status pills, timestamps, booleans

#### Job Editor
```javascript
renderJobEditor()           // Loads job into full-page editor
renderEditorTasks()         // Renders task cards
addEditorTask()             // Adds new task card
removeEditorTask(index)     // Removes task card
saveJobFromEditor()         // POST or PUT based on currentJob.id
```
- Full-page interface replacing main content
- Dynamic task card creation/removal
- Owner dropdown populated from users API
- Status dropdown (enabled/disabled)
- Validation on save (name required)
- Export PDF button downloads a job summary PDF with all tasks

#### Modal System
- Modals live inside the owning component `view.html` (self-contained)
- Global shell modal handles restricted access

#### Component Loader
- Components are async-loaded from `public/components/<name>/view.html`
- Each component emits `loading` and `loaded` events
- Errors emit `component-error`, show a dashboard banner, and are logged client + server

#### Client Error Logging
- `POST /api/client-logs` logs client-side errors into `logs/server.log`
- Payload includes `component`, `message`, optional `context`

#### Chart Integration (Chart.js)
- Dashboard analytics with interactive charts
- Click handlers navigate to relevant pages
- Pie chart for run status distribution
- Bar charts for users/jobs over time
- Line chart for runs per day (includes zero-count days)

#### Run Logs
- Run Logs modal surfaces replay icons when Puppeteer tasks generated videos
- Icons open the corresponding `run_<id>_replay*.mp4` in a new tab
- Error screenshots appear as camera icons (max 5) and open the PNG in a new tab
- Run list uses stored `last_task_name` when task IDs change after edits

#### Prompts
- Prompts UI lists JSON files from `prompts/` in a datagrid
- Add/Edit/Delete are file-based operations backed by `/api/files`
- Editor surfaces `system`, `instructions`, and `output_format` fields (no raw JSON editing)
- Grid hides the `.json` extension; new names are normalized to lowercase with `_` and saved as `.json`

#### UI Flows
- UI Flows UI lists Puppeteer flow JSON files from `ui_flows/`
- Add/Edit/Delete are file-based operations backed by `/api/files`
- Editor allows raw JSON editing; grid hides the `.json` extension and normalizes new names
- Puppeteer flows download files to `logs/tmp` (download directory is set by the runner)

### State Management

Global variables in `app.js`:
- `currentUser` - Logged-in user object
- `currentJob` - Job being edited (with tasks array)
- `currentPage` - Active page name for routing

Session persistence via server-side Express sessions.

## API Architecture

RESTful API with session-based authentication. All endpoints require authentication except `/api/auth/signup` and `/api/auth/login`.

### Authentication (`/api/auth`)

**POST `/api/auth/signup`**
- Body: `{ username, password, email }`
- Creates user with `approved: 0`, `admin: 0`
- Special case: username 'admin' is auto-approved
- Returns: `{ success: true }`

**POST `/api/auth/login`**
- Body: `{ username, password }`
- Validates credentials with argon2
- Creates server-side session
- Returns: `{ success: true }`

**POST `/api/auth/logout`**
- Destroys session
- Returns: `{ success: true }`

### Client Logs (`/api/client-logs`)

**POST `/api/client-logs`**
- Used by the frontend to log component errors into server logs
- Body: `{ level, message, component, context?, error? }`
- Returns: `{ success: true }`

### Users (`/api/users`) - Admin Only

**GET `/api/users`**
- Returns all users with audit fields
- Username is resolved for modified_by

**POST `/api/users`**
- Body: `{ username, password, email, admin?, approved?, name?, picture? }`
- Hashes password with argon2
- Sets audit fields (created_date, modified_date, modified_by)
- Returns: `{ id }`

**PUT `/api/users/:id`**
- Body: Same as POST (password optional)
- Updates modified_date and modified_by
- Returns: `{ success: true }`

**DELETE `/api/users/:id`**
- Removes user and cascades to related records
- Returns: `{ success: true }`

### Jobs (`/api/jobs`)

**GET `/api/jobs`**
- Returns user's jobs with nested tasks array
- Resolves owner ID to ownerUsername for display
- Example response:
```json
[{
  "id": 1,
  "name": "ETL Pipeline",
  "description": "Data processing",
  "owner": 2,
  "ownerUsername": "john",
  "status": "enabled",
  "tasks": [
    {
      "id": 1,
      "name": "Extract",
      "agent": "data-agent",
      "parameters": "{\"source\":\"db1\"}",
      "task_order": 1
    }
  ]
}]
```

**POST `/api/jobs`**
- Body: `{ name, description, owner, status, tasks: [] }`
- Creates job and all nested tasks in transaction
- Sets user_id to current user
- Auto-assigns task_order to tasks
- Returns: `{ id }`

**POST `/api/jobs/pdf`**
- Body: Job payload from the editor (job + tasks)
- Returns a downloadable PDF summary

**PUT `/api/jobs/:id`**
- Body: Same as POST
- Deletes existing tasks and recreates from payload
- Updates modified_date and modified_by
- Returns: `{ success: true }`

**DELETE `/api/jobs/:id`**
- Removes job (tasks cascade automatically)
- Returns: `{ success: true }`

### Engines (`/api/engines`)

Standard CRUD operations with audit trail.

**GET** `/api/engines` - List all  
**POST** `/api/engines` - Create (body: `{ name, description }`)  
**PUT** `/api/engines/:id` - Update  
**DELETE** `/api/engines/:id` - Remove

### Settings (`/api/settings`) - Admin Only

**GET `/api/settings`**
- Decrypts all values before returning
- Includes audit trail with username resolution

**POST `/api/settings`**
- Body: `{ key, value }`
- Encrypts value with AES-256-GCM before storage
- Returns: `{ id }`

**PUT `/api/settings/:id`**
- Body: `{ key, value }`
- Re-encrypts value on update
- Returns: `{ success: true }`

**DELETE `/api/settings/:id`**
- Returns: `{ success: true }`

### Analytics (`/api/analytics`)

**GET `/api/analytics/users`**
- Returns users grouped by date for charting

**GET `/api/analytics/jobs`**
- Returns jobs grouped by date for charting

**GET `/api/analytics/runs`**
- Returns total run count for the period

**GET `/api/analytics/runs/status`**
- Returns run counts grouped by status

**GET `/api/analytics/runs-per-day`**
- Returns run counts by day (zero-filled for missing days)

### Runs (`/api/runs`)

**GET `/api/runs`**
- Returns completed jobs with execution history
- Filtered to current user's jobs
- In the Runs UI, `start_datetime` shows `scheduled_time` when status is `scheduled`
- Runs UI includes a job filter dropdown to scope the list to a single job
- Optional query: `job_id` to return runs for a single job
- Runs UI shows a line chart of run outcomes (finished=100, error/aborted=0) filtered by job
- Clicking a chart point opens the Run Logs modal for that run

**GET `/api/runs/:id/replays`**
- Returns replay video files for a run (max 5, owners/admins only)

**GET `/api/runs/:id/replay/:file`**
- Serves a specific replay video file (owners/admins only)

**GET `/api/runs/:id/screenshots`**
- Returns error screenshot files for a run (max 5, owners/admins only)

**GET `/api/runs/:id/screenshot/:file`**
- Serves a specific error screenshot file (owners/admins only)

### Files (`/api/files`)

**GET `/api/files?folder=prompts`**
- Lists files for a supported folder (paged)

**GET `/api/files?folder=ui_flows`**
- Lists UI flow files (paged)

**GET `/api/files/:name?folder=prompts`**
- Returns file content

**GET `/api/files/:name?folder=ui_flows`**
- Returns UI flow file content

**POST `/api/files`**
- Body: `{ name, content, folder }`
- Creates a new file in the folder

**PUT `/api/files/:name`**
- Body: `{ name?, content, folder }`
- Updates file content (and optionally renames)

**DELETE `/api/files/:name?folder=prompts`**
- Deletes a file

**DELETE `/api/files/:name?folder=ui_flows`**
- Deletes a UI flow file

## Security Features

- **Password Security**: Argon2 hashing for user passwords
- **Settings Encryption**: AES-256-GCM encryption for sensitive settings
- **Session Management**: Server-side session storage
- **Role-Based Access**: Admin-only routes for sensitive operations
- **Audit Trail**: Complete tracking of who created/modified records
- **Input Validation**: Server-side validation on all endpoints

## Environment Variables

- `ENCRYPTION_KEY` - 32-character key for AES-256-GCM encryption (defaults to 'perceptor-secret-key-32-chars!!')
- Set this in production for enhanced security

## Responsive Design

The application uses a progressive column collapse system:
- **Desktop (>900px)**: All columns visible
- **Tablet (600-900px)**: Hides lower priority columns (priority-3)
- **Mobile (<600px)**: Shows only essential columns (priority-1: id, username, key, value, name, modified_date)

Dashboard adapts to screen size:
- Desktop: 2-column chart grid
- Mobile: Single column stacked layout

## Security Architecture

### Authentication & Sessions
- **Password Hashing**: Argon2 with default parameters (memory-hard, GPU-resistant)
- **Session Storage**: express-session with in-memory store (production should use Redis/database)
- **Session Cookie**: HttpOnly, secure in production, 24-hour expiration
- **Login Flow**: Username/password → argon2.verify() → create session → redirect to dashboard

### Authorization
- **Middleware**: `requireAuth()` checks session on all protected routes
- **Role-Based Access**: `requireAdmin()` for users, settings endpoints
- **User Approval**: Only approved users can log in (checked on login)

### Data Encryption
- **Algorithm**: AES-256-GCM (authenticated encryption)
- **Key Management**: Environment variable `ENCRYPTION_KEY` (32 chars)
- **Use Case**: Settings values encrypted at rest
- **Implementation**: Node.js crypto module with random IV per encryption

### Audit Trail
All mutations tracked with:
- `created_date`: Unix timestamp (seconds since epoch)
- `modified_date`: Updated on every change
- `modified_by`: User ID who performed the action

Self-signup sets `created_by` and `modified_by` to own user ID.

## Development Guide

### Adding a New Table

1. **Update `db.js`** with CREATE TABLE statement
2. **Add audit columns** (created_date, modified_date, modified_by)
3. **Create route file** in `routes/` directory
4. **Implement CRUD endpoints** with session checks
5. **Register route** in `server.js`
6. **Add frontend placeholder** in `index.html` with `data-component`
7. **Create component view** in `public/components/<name>/view.html`
8. **Register component** in `uiComponentMap` (app.js) and add a `show<Name>()` that awaits `ensureComponentLoaded`
9. **Add grid rendering** in `app.js` with `createDataGrid()`
10. **Add menu item** in sidebar navigation

### Modifying Job/Task Logic

Jobs and tasks are tightly coupled. When modifying:
- **Jobs route** (`routes/jobs.js`): Handles nested task creation
- **Frontend editor** (`app.js`: `renderJobEditor()`, `saveJobFromEditor()`)
- **Database schema** (`db.js`): CASCADE delete ensures referential integrity

### Adding API Endpoints

1. Create function in appropriate route file
2. Apply middleware: `requireAuth`, `requireAdmin` as needed
3. Access session user: `req.session.user`
4. Set audit fields: Use `Date.now() / 1000` for Unix timestamp
5. Return consistent JSON: `{ success: true, data: ... }` or `{ error: 'message' }`

## Configuration

### Environment Variables
- `ENCRYPTION_KEY` - 32-char key for AES-256-GCM (default: 'perceptor-secret-key-32-chars!!')
- `PORT` - Server port (default: 3000)
- `SESSION_SECRET` - Express session secret (default: 'your-secret-key')

### Grid Column Configuration
- `public/grid-configs.json` - Defines visible columns per entity
- Format: `{ "users": ["id", "username", "email"], ... }`

## Key Design Decisions

### Jobs & Tasks Architecture
- **Jobs are containers for tasks**: Tasks no longer exist independently
- **Cascade delete**: Removing a job automatically removes all its tasks
- **Task ordering**: Tasks within a job are automatically ordered (task_order field)
- **Owner as user reference**: Owner field is an INTEGER foreign key to users table, displayed as username in UI

### Status Enum
- Jobs use status enum ('enabled', 'disabled') instead of free-form text
- Database enforces valid values with CHECK constraint
- UI displays status as color-coded pills for visual clarity
- Only 'enabled' jobs can be scheduled by the runner

### Email Validation
- Frontend validation using regex: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`
- Email required for new user signups
- Stored in users table for future notifications

## Troubleshooting

### Database Issues
- **Schema mismatch**: Delete `perceptor.db` to recreate with current schema
- **Foreign key errors**: Ensure parent records exist before creating children
- **Audit column null**: Check that `req.session.user.id` is set on mutations

### Authentication Issues
- **Session lost**: Check cookie settings, ensure server hasn't restarted (in-memory sessions)
- **Password not matching**: Verify argon2 hashing on both signup and login
- **Admin approval**: Manually update: `sqlite3 perceptor.db "UPDATE users SET approved = 1 WHERE username = 'someuser';"`

### Frontend Issues
- **Page not rendering**: Check browser console for JavaScript errors
- **Grid not updating**: Hard refresh (Cmd+Shift+R) or check API response in Network tab
- **Modal not closing**: Verify `closeModal()` is called in event handlers

### Runner Issues
- **Jobs not processing**: Ensure runner is running (`npm run runner`)
- **Status not updating**: Check runner console output for errors
- **Enabled jobs skipped**: Verify job status is 'enabled' in database
