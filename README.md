# GBM Perceptor MVP

A full-stack web application for managing Gradient Boosting Model (GBM) jobs with nested task workflows, user management, and system configuration. Built with Node.js, Express, and SQLite.

## Architecture Overview

### System Components

**Backend (Node.js + Express)**
- RESTful API with route-based organization
- Session-based authentication with server-side storage
- SQLite database with better-sqlite3 for synchronous operations
- Argon2 password hashing for security
- AES-256-GCM encryption for sensitive settings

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

### Application Flow

1. **Authentication Layer**: Users sign up → admin approves → users gain access
2. **Job Management**: Jobs contain ordered tasks → tasks define work to be done
3. **Processing**: Background runner picks up enabled jobs → executes tasks → stores results
4. **Monitoring**: Dashboard shows real-time statistics → users view job results

## Project Structure

```
/
├── server.js              # Express app & API routes setup
├── db.js                  # Database schema & migrations
├── runner.js              # Background job processor
├── package.json           # Dependencies & npm scripts
├── routes/
│   ├── auth.js           # Authentication endpoints
│   ├── users.js          # User management (admin)
│   ├── jobs.js           # Job CRUD with nested tasks
│   ├── engines.js        # Engine management
│   ├── settings.js       # Encrypted settings (admin)
│   ├── runs.js           # Job execution history
│   └── analytics.js      # Dashboard statistics
├── public/
│   ├── index.html        # SPA shell with all modals/pages
│   ├── app.js            # Frontend logic & routing
│   ├── styles.css        # Global styles
│   └── grid-configs.json # Datagrid column configurations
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
  output_dir TEXT,                 -- Output file path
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

### Relationships

```
users (1) ──< (N) jobs [user_id]     # User creates many jobs
users (1) ──< (N) jobs [owner]       # User owns many jobs
jobs  (1) ──< (N) tasks              # Job contains many tasks (cascade delete)
users (1) ──< (N) users [modified_by] # Self-referencing audit trail
```

## Installation

1. Install dependencies: `npm install`
2. Start the server: `npm start`
3. In another terminal, start the runner: `npm run runner`
4. Open http://localhost:3000 in your browser

## Default Admin Setup

The system automatically approves the 'admin' user on first run. Create this user during signup to have full administrative access.

## Frontend Architecture

### Single Page Application (SPA)

The frontend is built without frameworks, using vanilla JavaScript with a simple routing system.

**File: `public/index.html`**
- Contains all page sections and modals in hidden `<div>` elements
- Auth forms (login, signup)
- Main application shell (header, sidebar, content area)
- All CRUD modals pre-rendered (users, jobs, engines, settings)
- Job editor as full-page interface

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

#### Modal System
- Color-coded headers: green (add), blue (edit), red (delete)
- Reusable modals for all entities
- Form population from selected row data
- Enter key support for form submission

#### Chart Integration (Chart.js)
- Dashboard analytics with interactive charts
- Click handlers navigate to relevant pages
- Pie chart for task distribution
- Line chart for jobs over time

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
- Returns: `{ success: true, user: {...} }`

**POST `/api/auth/logout`**
- Destroys session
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

**GET `/api/analytics/stats`**
- Returns: `{ totalUsers, totalJobs, totalTasks, totalEngines }`

**GET `/api/analytics/jobs-over-time`**
- Returns jobs grouped by date for charting

**GET `/api/analytics/task-distribution`**
- Returns task counts by agent type

### Runs (`/api/runs`)

**GET `/api/runs`**
- Returns completed jobs with execution history
- Filtered to current user's jobs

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
6. **Add frontend page** in `index.html`
7. **Add grid rendering** in `app.js` with `createDataGrid()`
8. **Add menu item** in sidebar navigation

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