# GBM Perceptor MVP

A comprehensive web application for managing Gradient Boosting Model (GBM) tasks, jobs, engines, and system settings with user authentication and role-based access control.

## Features

### Authentication & Authorization
- User signup with admin approval workflow
- Secure login with argon2 password hashing
- Admin and non-admin user roles
- Session-based authentication
- Enter key support on login/signup forms

### User Management
- Full CRUD operations for users (admin only)
- User approval system (approved/pending status)
- Admin privilege management
- Audit trail tracking (created_date, modified_date, modified_by)
- Delete confirmation with user details

### Task Management
- Create, read, update, and delete tasks
- JSON configuration support for GBM parameters
- User-scoped task ownership
- Audit trail for all task operations

### Job Management
- Create and track jobs based on tasks
- Job status tracking (pending, running, completed)
- View job results
- Background job processing via runner
- Audit columns for job lifecycle tracking

### Engine Management
- CRUD operations for GBM engines
- Name and description fields
- Audit trail in edit popup (created_date, modified_date, modified_by)
- Username resolution for modified_by field

### Settings Management (Admin Only)
- Secure key-value storage with AES-256-GCM encryption
- Admin-only access with role verification
- Full CRUD operations with encrypted values
- Decryption for authorized viewing
- Audit trail in edit popup
- Reversible encryption for retrievable values

### Runs Management
- View completed jobs
- Historical job execution tracking

### UI/UX Features
- Responsive datagrids with priority-based column collapse
  - Priority 1 (always visible): id, username, key, value
  - Priority 2 (hide < 600px): admin, approved, status, name, task_name
  - Priority 3 (hide < 900px): audit columns
- Color-coded modal popups:
  - Green header for "Add" operations
  - Blue header for "Edit" operations
  - Red header for "Delete" confirmations
- Consistent page headers with add buttons (SVG icons)
- Left-aligned data with centered headers in grids
- 5px left margin on first column for better spacing
- Pills theme with rounded corners (20px border-radius)
- Dark header and sidebar (#333 background)
- Collapsible sidebar menu

## Tech Stack

- **Backend**: Node.js + Express 4.x
- **Database**: SQLite with better-sqlite3
- **Authentication**: express-session, argon2 for password hashing
- **Encryption**: AES-256-GCM via Node.js crypto (for settings values)
- **Frontend**: Vanilla JavaScript, HTML5, CSS3
- **Architecture**: RESTful API, server-side session management

## Database Schema

All tables include audit columns:
- `created_date` (INTEGER, epoch timestamp)
- `modified_date` (INTEGER, epoch timestamp)
- `modified_by` (INTEGER, user ID reference)

### Tables
- **users**: id, username, password_hash, admin, approved, name, picture, + audit columns
- **tasks**: id, user_id, name, config, + audit columns
- **jobs**: id, task_id, status, created_at, result, + audit columns
- **engines**: id, name, description, + audit columns
- **settings**: id, key, value (encrypted), + audit columns

## Installation

1. Install dependencies: `npm install`
2. Start the server: `npm start`
3. In another terminal, start the runner: `npm run runner`
4. Open http://localhost:3000 in your browser

## Default Admin Setup

The system automatically approves the 'admin' user on first run. Create this user during signup to have full administrative access.

## Usage

### Initial Setup
1. Signup with username "admin" and a secure password
2. Login with admin credentials
3. Access Users Management to approve other users

### Standard Workflow
1. Create tasks with JSON configurations (e.g., `{"learning_rate": 0.1, "n_estimators": 100}`)
2. Create jobs from tasks
3. The runner processes jobs and updates status
4. View results in the Runs section

### Admin Functions
- Manage users (create, edit, delete, approve)
- Configure engines for GBM processing
- Manage encrypted system settings
- All admin operations are audited

## API Endpoints

### Authentication
- `POST /api/auth/signup` - Create new user account
- `POST /api/auth/login` - User login
- `POST /api/auth/logout` - User logout

### Users (Requires Auth)
- `GET /api/users` - List all users
- `POST /api/users` - Create user
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user

### Tasks (Requires Auth)
- `GET /api/tasks` - List user's tasks
- `POST /api/tasks` - Create task
- `PUT /api/tasks/:id` - Update task
- `DELETE /api/tasks/:id` - Delete task

### Jobs (Requires Auth)
- `GET /api/jobs` - List user's jobs
- `POST /api/jobs` - Create job
- `PUT /api/jobs/:id` - Update job
- `DELETE /api/jobs/:id` - Delete job

### Engines (Requires Auth)
- `GET /api/engines` - List all engines
- `POST /api/engines` - Create engine
- `PUT /api/engines/:id` - Update engine
- `DELETE /api/engines/:id` - Delete engine

### Settings (Admin Only)
- `GET /api/settings` - List all settings (decrypted)
- `POST /api/settings` - Create setting (encrypted)
- `PUT /api/settings/:id` - Update setting (encrypted)
- `DELETE /api/settings/:id` - Delete setting

### Runs (Requires Auth)
- `GET /api/runs` - List completed jobs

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
- **Tablet (600-900px)**: Hides audit columns (priority-3)
- **Mobile (<600px)**: Shows only essential columns (priority-1)

## Troubleshooting

- Ensure Node.js is installed
- Check that port 3000 is available
- Database file `perceptor.db` is created automatically
- Hard refresh (Cmd+Shift+R / Ctrl+Shift+R) if grid columns don't update
- Check browser console for JavaScript errors
- Verify admin status if Settings menu is not visible

## Future Enhancements

- Email notifications for user approval
- Advanced GBM configuration UI
- Job scheduling and recurring tasks
- Export/import functionality for configurations
- Detailed job execution logs
- Multi-tenancy support